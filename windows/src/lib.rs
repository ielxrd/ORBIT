//! Read-only disk indexer for ORBIT. Folder ids are assigned in discovery order.
//! Only the directory aggregates and a bounded batch of filenames stay in Rust.
use serde_json::json;
use std::{
    fs, io,
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
    time::UNIX_EPOCH,
};

const BATCH: usize = 2048;
#[derive(Clone, Copy, Debug, Default)]
struct Totals {
    parent: usize,
    bytes: u64,
    files: u64,
    dirs: u64,
    modified: u64,
    accessed: u64,
}

fn skip(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Do not descend into junctions, symbolic links or cloud reparse points.
        if meta.file_attributes() & 0x400 != 0 {
            return true;
        }
    }
    meta.file_type().is_symlink() || !(meta.is_dir() || meta.is_file())
}

/// Emit the index in bounded messages. Cancellation or a closed consumer
/// stops traversal without changing the map currently displayed by the UI.
pub mod live;
pub fn scan(
    base: &Path,
    id: u64,
    capacity: Option<u64>,
    cancel: &AtomicBool,
    emit: impl FnMut(String) -> bool,
) -> io::Result<()> {
    scan_with(base, id, capacity, cancel, &live::Policy::default(), emit)
}
fn scan_with(
    base: &Path,
    id: u64,
    capacity: Option<u64>,
    cancel: &AtomicBool,
    policy: &live::Policy,
    mut emit: impl FnMut(String) -> bool,
) -> io::Result<()> {
    let source = fs::canonicalize(base)?;
    let mut faults = 0;
    let mut count = 0usize;
    let mut fault = |error: io::Error| -> io::Result<()> {
        if !matches!(
            error.kind(),
            io::ErrorKind::PermissionDenied | io::ErrorKind::NotFound | io::ErrorKind::InvalidInput
        ) {
            faults += 1;
            if faults >= 5 {
                return Err(io::Error::other(format!(
                    "Повторные ошибки чтения. Сканирование остановлено. {error}"
                )));
            }
        }
        Ok(())
    };
    if !source.is_dir() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Выберите папку или диск.",
        ));
    }
    let name = base.to_string_lossy().replace('\\', "/");
    let name = if name == "/" {
        "/"
    } else {
        name.trim_end_matches('/')
    };
    if !emit(json!({"type":"start","id":id,"name":name,"capacity":capacity}).to_string()) {
        return Ok(());
    }
    let mut totals = vec![Totals::default()];
    let mut stack = vec![(0usize, source)];
    let mut rows: Vec<(usize, String, Option<u64>, u64, u64)> = Vec::with_capacity(BATCH);
    let (mut skipped, mut files, mut size) = (0u64, 0u64, 0u64);
    while let Some((parent, dir)) = stack.pop() {
        if cancel.load(Ordering::Relaxed) {
            return Ok(());
        }
        let entries = match fs::read_dir(dir) {
            Ok(list) => list,
            Err(e) if parent == 0 => return Err(e),
            Err(e) => {
                fault(e)?;
                skipped += 1;
                continue;
            }
        };
        for result in entries {
            if cancel.load(Ordering::Relaxed) {
                return Ok(());
            }
            count += 1;
            if count % 128 == 0 {
                if policy.slow {
                    std::thread::sleep(std::time::Duration::from_millis(6))
                }
                if !policy.running(cancel) {
                    return Ok(());
                }
            }
            let (entry, meta) = match result.and_then(|e| e.metadata().map(|m| (e, m))) {
                Ok(pair) => pair,
                Err(e) => {
                    fault(e)?;
                    skipped += 1;
                    continue;
                }
            };
            if policy.ignored(&entry.path()) {
                continue;
            }
            if skip(&meta) {
                skipped += 1;
                continue;
            }
            let stamp = meta
                .modified()
                .ok()
                .and_then(|v| v.duration_since(UNIX_EPOCH).ok())
                .map(|v| v.as_millis() as u64)
                .unwrap_or_default();
            let access = if meta.is_file() {
                meta.accessed()
                    .ok()
                    .and_then(|v| v.duration_since(UNIX_EPOCH).ok())
                    .map(|v| v.as_millis() as u64)
                    .unwrap_or_default()
            } else {
                0
            };
            let bytes = if meta.is_dir() {
                stack.push((totals.len(), entry.path()));
                totals.push(Totals {
                    parent,
                    modified: stamp,
                    ..Default::default()
                });
                None
            } else {
                let t = &mut totals[parent];
                t.files += 1;
                t.bytes = t.bytes.saturating_add(meta.len());
                t.modified = t.modified.max(stamp);
                t.accessed = t.accessed.max(access);
                files += 1;
                size = size.saturating_add(meta.len());
                Some(meta.len())
            };
            rows.push((
                parent,
                entry.file_name().to_string_lossy().into_owned(),
                bytes,
                stamp,
                access,
            ));
            if rows.len() == BATCH {
                if !emit(json!({"type":"rows","id":id,"items":rows,"files":files,"bytes":size,"skipped":skipped}).to_string()) {return Ok(())}
                rows.clear();
            }
        }
    }
    if !rows.is_empty() && !emit(json!({"type":"rows","id":id,"items":rows,"files":files,"bytes":size,"skipped":skipped}).to_string()){return Ok(())}
    // Children always have larger ids, so deep trees need no recursion.
    for i in (1..totals.len()).rev() {
        let child = totals[i];
        let t = &mut totals[child.parent];
        t.bytes = t.bytes.saturating_add(child.bytes);
        t.files += child.files;
        t.dirs += child.dirs + 1;
        t.modified = t.modified.max(child.modified);
        t.accessed = t.accessed.max(child.accessed);
    }
    for (i, chunk) in totals.chunks(BATCH).enumerate() {
        if cancel.load(Ordering::Relaxed) {
            return Ok(());
        }
        let stats: Vec<_> = chunk
            .iter()
            .map(|t| (t.bytes, t.files, t.dirs, t.modified, t.accessed))
            .collect();
        if !emit(json!({"type":"totals","id":id,"offset":i*BATCH,"items":stats}).to_string()) {
            return Ok(());
        }
    }
    emit(json!({"type":"done","id":id,"skipped":skipped}).to_string());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;
    fn fixture(tag: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!(
            "orbit-{}-{}-{}",
            std::process::id(),
            tag,
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(d.join("Космос/empty")).unwrap();
        fs::write(d.join("книга.txt"), [3u8; 217]).unwrap();
        fs::write(d.join("Космос/a.bin"), [1u8; 41]).unwrap();
        fs::write(d.join("Космос/zero"), []).unwrap();
        d
    }
    #[test]
    fn sums_and_empty_dirs() {
        let d = fixture("totals");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&d, d.join("loop")).unwrap();
        let mut packets = Vec::new();
        scan(&d, 5, None, &AtomicBool::new(false), |v| {
            packets.push(serde_json::from_str::<Value>(&v).unwrap());
            true
        })
        .unwrap();
        assert_eq!(packets[1]["items"].as_array().unwrap().len(), 5);
        let root = &packets[2]["items"][0];
        assert_eq!(root[0], 258);
        assert_eq!(root[1], 3);
        assert_eq!(root[2], 2);
        assert_eq!(packets[2]["items"][1][0], 41);
        assert_eq!(packets[3]["type"], "done");
        #[cfg(unix)]
        assert_eq!(packets[3]["skipped"], 1);
        fs::remove_dir_all(d).unwrap()
    }
    #[test]
    fn cancellation() {
        let d = fixture("cancel");
        let flag = AtomicBool::new(false);
        let mut n = 0;
        scan(&d, 1, None, &flag, |_| {
            n += 1;
            flag.store(true, Ordering::Relaxed);
            true
        })
        .unwrap();
        assert_eq!(n, 1);
        assert!(scan(&d.join("bad"), 2, None, &flag, |_| true).is_err());
        fs::remove_dir_all(d).unwrap();
    }
}

// File commands use a scan identifier plus a sequence of individual names.
// No absolute path or parent traversal is accepted from a web message.
pub fn check_name(name: &str) -> io::Result<()> {
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    let reserved = matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || ((stem.starts_with("COM") || stem.starts_with("LPT"))
        && stem.chars().count() == 4
        && "0123456789¹²³".contains(stem.chars().last().unwrap()));
    if reserved
        || name.is_empty()
        || name.ends_with([' ', '.'])
        || name
            .chars()
            .any(|c| c.is_control() || "<>:\"/\\|?*".contains(c) || c == '\u{fffd}')
    {
        return Err(io::Error::other("Недопустимое имя для Windows."));
    }
    Ok(())
}
pub fn resolve(base: &Path, rel: &str, write: bool) -> io::Result<std::path::PathBuf> {
    let base = fs::canonicalize(base)?;
    let mut path = base.clone();
    if !rel.is_empty() {
        for name in rel.split('/') {
            check_name(name)?;
            path.push(name);
            let meta = fs::symlink_metadata(&path)?;
            #[cfg(windows)]
            if write && std::os::windows::fs::MetadataExt::file_attributes(&meta) & 4 != 0 {
                return Err(io::Error::other("Защищённый системный объект."));
            }
            if skip(&meta) {
                return Err(io::Error::other("Ссылки и точки подключения пропускаются."));
            }
        }
    }
    let canonical = fs::canonicalize(&path)?;
    if !canonical.starts_with(&base) || canonical != path {
        return Err(io::Error::other("Путь изменился. Обновите карту."));
    }
    if write {
        let tidy = canonical
            .to_string_lossy()
            .replace('\\', "/")
            .to_lowercase();
        if tidy.split('/').any(|v| {
            matches!(
                v,
                "windows"
                    | "program files"
                    | "program files (x86)"
                    | "programdata"
                    | "$recycle.bin"
                    | "system volume information"
                    | "boot"
                    | "recovery"
                    | "efi"
                    | "pagefile.sys"
                    | "swapfile.sys"
                    | "hiberfil.sys"
            )
        }) {
            return Err(io::Error::other(
                "ORBIT не изменяет системные папки и файлы.",
            ));
        }
    }
    Ok(canonical)
}
pub fn identical(a: &Path, b: &Path) -> io::Result<bool> {
    use std::io::Read;
    let (mut f, mut g) = (fs::File::open(a)?, fs::File::open(b)?);
    let len = f.metadata()?.len();
    if len != g.metadata()?.len() {
        return Ok(false);
    }
    let (mut x, mut y) = (vec![0u8; 262144], vec![0u8; 262144]);
    let mut left = len;
    while left > 0 {
        let count = left.min(x.len() as u64) as usize;
        f.read_exact(&mut x[..count])?;
        g.read_exact(&mut y[..count])?;
        if x[..count] != y[..count] {
            return Ok(false);
        }
        left -= count as u64;
    }
    Ok(f.metadata()?.len() == len && g.metadata()?.len() == len)
}

#[test]
fn command_paths_and_content() {
    for s in [
        "..", "..\\bad", "D:", "a/b", "a.", "con.txt", "NUL", "lpt1", "a:b", "",
    ] {
        assert!(check_name(s).is_err());
    }
    let path = std::env::temp_dir().join(format!("orbit-content-{}", std::process::id()));
    fs::create_dir(&path).unwrap();
    let a = path.join("файл");
    let b = path.join("copy");
    fs::write(&a, vec![42u8; 300001]).unwrap();
    fs::copy(&a, &b).unwrap();
    assert!(identical(&a, &b).unwrap());
    assert!(resolve(&path, "файл", true).is_ok());
    assert!(resolve(&path, "../copy", false).is_err());
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&a, path.join("link")).unwrap();
        assert!(resolve(&path, "link", true).is_err());
    }
    let mut buf = fs::read(&a).unwrap();
    buf[300000] = 43;
    fs::write(&b, buf).unwrap();
    assert!(!identical(&a, &b).unwrap());
    fs::remove_dir_all(path).unwrap();
}

pub mod engine;
mod sky;
