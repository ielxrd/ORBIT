// Keep only one message in flight per scan. A cache holds the last completed
// traversal, never file contents or commands. It is read-only until revalidated.
use super::{resolve, scan_with, skip};
use notify::{EventKind, RecursiveMode, Watcher};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs,
    io::{self, BufRead, BufReader, BufWriter, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    },
    thread,
    time::{Duration, Instant, UNIX_EPOCH},
};
#[derive(Clone, Default)]
pub struct Policy {
    pub slow: bool,
    pub watch: bool,
    pub paused: Arc<AtomicBool>,
    pub cache: Option<PathBuf>,
    pub bypass_cache: bool,
    pub excluded: Option<PathBuf>,
}
impl Policy {
    pub fn running(&self, cancel: &AtomicBool) -> bool {
        while self.paused.load(Ordering::Relaxed) && !cancel.load(Ordering::Relaxed) {
            thread::sleep(Duration::from_millis(130))
        }
        !cancel.load(Ordering::Relaxed)
    }
    pub fn ignored(&self, p: &Path) -> bool {
        self.excluded.as_ref().is_some_and(|e| p.starts_with(e))
            || p.components().any(|c| {
                ["$RECYCLE.BIN", "System Volume Information"]
                    .iter()
                    .any(|name| c.as_os_str().eq_ignore_ascii_case(name))
            })
    }
}
fn saved(path: &Path, id: u64, emit: &mut impl FnMut(String) -> bool) -> io::Result<()> {
    let f = BufReader::new(fs::File::open(path)?);
    for line in f.lines() {
        let mut v: Value = serde_json::from_str(&line?)?;
        if !matches!(
            v["type"].as_str(),
            Some("rows" | "start" | "totals" | "done")
        ) {
            break;
        }
        v["id"] = id.into();
        v["cached"] = true.into();
        if !emit(v.to_string()) {
            break;
        }
    }
    Ok(())
}
fn metadata(m: &fs::Metadata) -> (u64, u64) {
    let stamp = |t: io::Result<std::time::SystemTime>| {
        t.ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |t| t.as_millis() as u64)
    };
    (stamp(m.modified()), stamp(m.accessed()))
}
fn ingest(
    base: &Path,
    id: u64,
    capacity: Option<u64>,
    cancel: &AtomicBool,
    policy: &Policy,
    emit: &mut impl FnMut(String) -> bool,
) -> io::Result<()> {
    let tmp = policy
        .cache
        .as_ref()
        .map(|p| p.with_extension(format!("{}-{id}.part", std::process::id())));
    let mut file = tmp
        .as_ref()
        .and_then(|p| fs::File::create(p).ok())
        .map(BufWriter::new);
    let mut complete = false;
    let result = scan_with(base, id, capacity, cancel, policy, |s| {
        if cancel.load(Ordering::Relaxed) {
            return false;
        }
        if file.as_mut().is_some_and(|f| writeln!(f, "{s}").is_err()) {
            file = None
        }
        complete = s.contains("\"type\":\"done\"");
        emit(s)
    });
    if let (Some(dst), Some(src)) = (&policy.cache, tmp) {
        let ok = complete && result.is_ok() && file.as_mut().is_some_and(|f| f.flush().is_ok());
        drop(file);
        if !ok || fs::rename(&src, dst).is_err() {
            let _ = fs::remove_file(src);
        }
    }
    result
}
pub fn stream(
    base: &Path,
    id: u64,
    capacity: Option<u64>,
    cancel: &AtomicBool,
    policy: &Policy,
    mut emit: impl FnMut(String) -> bool,
) -> io::Result<()> {
    let path = base.canonicalize()?;
    if let Some(cache) = policy.cache.as_ref().filter(|_| !policy.bypass_cache) {
        let _ = saved(cache, id, &mut emit);
    }
    if !policy.running(cancel) {
        return Ok(());
    }
    let (tx, rx) = mpsc::sync_channel(8192);
    let overflow = Arc::new(AtomicBool::new(false));
    let overflowed = overflow.clone();
    let rule = policy.clone();
    let watcher = if policy.watch {
        notify::recommended_watcher(move |event: notify::Result<notify::Event>| match event {
            Ok(e) if !e.need_rescan() => {
                if matches!(e.kind, EventKind::Access(_)) {
                    return;
                }
                let directory_changed = matches!(
                    e.kind,
                    EventKind::Modify(
                        notify::event::ModifyKind::Any
                            | notify::event::ModifyKind::Metadata(_)
                            | notify::event::ModifyKind::Data(_)
                    )
                );
                for p in e.paths {
                    if !rule.ignored(&p) && tx.try_send((p, !directory_changed)).is_err() {
                        overflowed.store(true, Ordering::Relaxed)
                    }
                }
            }
            _ => overflowed.store(true, Ordering::Relaxed),
        })
        .and_then(|mut w| {
            w.watch(&path, RecursiveMode::Recursive)?;
            Ok(w)
        })
        .ok()
    } else {
        None
    };
    ingest(base, id, capacity, cancel, policy, &mut emit)?;
    if watcher.is_none() {
        if policy.watch {
            emit(json!({"type":"watchError","id":id}).to_string());
        }
        return Ok(());
    }
    let mut last_repair = None;
    while policy.running(cancel) {
        let mut pending = HashSet::new();
        if let Ok(e) = rx.recv_timeout(Duration::from_millis(200)) {
            pending.insert(e);
        }
        if pending.is_empty() && !overflow.load(Ordering::Relaxed) {
            continue;
        }
        let deadline =
            Instant::now() + Duration::from_millis(if policy.slow { 2800 } else { 1200 });
        while Instant::now() < deadline && pending.len() <= 4096 && policy.running(cancel) {
            if let Ok(e) = rx.recv_timeout(Duration::from_millis(125)) {
                pending.insert(e);
            }
        }
        if overflow.swap(false, Ordering::Relaxed) || pending.len() > 4096 {
            if last_repair.is_some_and(|t: Instant| t.elapsed() < Duration::from_secs(60)) {
                emit(json!({"type":"watchError","id":id}).to_string());
                break;
            }
            for _ in rx.try_iter().take(8192) {}
            last_repair = Some(Instant::now());
            ingest(base, id, capacity, cancel, policy, &mut emit)?;
            continue;
        }
        let mut changes = Vec::new();
        for (p, recursive) in &pending {
            if !policy.running(cancel) {
                return Ok(());
            }
            if (!recursive && pending.contains(&(p.clone(), true)))
                || p.ancestors()
                    .skip(1)
                    .any(|p| pending.contains(&(p.to_owned(), true)))
            {
                continue;
            }
            let Ok(relative) = p.strip_prefix(&path) else {
                continue;
            };
            let Some(rel) = relative
                .to_str()
                .filter(|s| !s.is_empty())
                .map(|s| s.replace('\\', "/"))
            else {
                continue;
            };
            let real = match resolve(&path, &rel, false) {
                Ok(p) => p,
                Err(e) if e.kind() == io::ErrorKind::NotFound => {
                    changes.push(json!([rel]));
                    continue;
                }
                Err(_) => continue,
            };
            let Ok(meta) = real.symlink_metadata() else {
                continue;
            };
            if skip(&meta) {
                continue;
            }
            let (m, a) = metadata(&meta);
            if meta.is_file() {
                changes.push(json!([rel, meta.len(), m, a]));
            } else if *recursive {
                // New or renamed subtree. Stream in the same bounded format as the initial index.
                let _ = scan_with(&real, id, None, cancel, policy, |packet| {
                    let Ok(data) = serde_json::from_str::<Value>(&packet) else {
                        return false;
                    };
                    emit(json!({"type":"subtree","id":id,"rel":rel,"data":data}).to_string())
                });
            }
        }
        for chunk in changes.chunks(512) {
            if !emit(json!({"type":"delta","id":id,"items":chunk}).to_string()) {
                return Ok(());
            }
        }
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn automatic_scan_restore_and_changes() {
        let temp = std::env::temp_dir().join(format!("orbit-live-{}", std::process::id()));
        let dir = temp.join("data");
        fs::create_dir_all(&dir).unwrap();
        let cache = temp.join("data.idx");
        fs::write(dir.join("sample"), b"1234").unwrap();
        let flag = Arc::new(AtomicBool::new(false));
        let mut policy = Policy {
            cache: Some(cache.clone()),
            ..Policy::default()
        };
        stream(&dir, 7, None, &flag, &policy, |_| true).unwrap();
        assert!(cache.exists());
        policy.bypass_cache = true;
        stream(&dir, 8, None, &flag, &policy, |msg| {
            assert_ne!(serde_json::from_str::<Value>(&msg).unwrap()["cached"], true);
            true
        })
        .unwrap();
        assert!(fs::read_to_string(&cache).unwrap().contains("\"id\":8"));
        policy.bypass_cache = false;
        policy.watch = true;
        let stop = flag.clone();
        let base = dir.clone();
        let (send, recv) = mpsc::channel();
        let worker = thread::spawn(move || {
            stream(&base, 13, None, &stop, &policy, |s| {
                send.send(serde_json::from_str::<Value>(&s).unwrap())
                    .is_ok()
            })
        });
        let wait = |kind: &str| loop {
            let v = recv.recv_timeout(Duration::from_secs(7)).unwrap();
            assert_eq!(v["id"], 13);
            if v["type"] == kind {
                break v;
            }
        };
        assert_eq!(wait("done")["cached"], true);
        assert_ne!(wait("done")["cached"], true);
        fs::write(dir.join("sample"), b"modified").unwrap();
        let v = wait("delta");
        assert_eq!(v["items"][0][1], 8);
        fs::create_dir(dir.join("sub")).unwrap();
        fs::write(dir.join("sub/one"), b"1").unwrap();
        assert_eq!(wait("subtree")["rel"], "sub");
        fs::remove_file(dir.join("sample")).unwrap();
        assert_eq!(wait("delta")["items"][0], json!(["sample"]));
        flag.store(true, Ordering::Relaxed);
        worker.join().unwrap().unwrap();
        fs::remove_dir_all(temp).unwrap();
    }
}
