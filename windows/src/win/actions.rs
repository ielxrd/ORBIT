use super::*;
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use windows::Win32::UI::Shell::*;
pub type Roots = HashMap<u64, (PathBuf, Option<u64>)>;
fn checked(roots: &Roots, item: &Value, write: bool, allow_root: bool) -> Result<PathBuf> {
    let (base, _) = roots
        .get(&item["scan"].as_u64().ok_or("Источник не выбран.")?)
        .ok_or("Повторите сканирование.")?;
    let rel = item["rel"].as_str().ok_or("Нет пути.")?;
    if rel.is_empty() && !allow_root {
        return Err("Операции с корнем запрещены.".into());
    }
    let path = orbit_desktop::resolve(base, rel, write)?;
    let m = fs::metadata(&path)?;
    if item["dir"].as_bool() != Some(m.is_dir())
        || (!m.is_dir()
            && (Some(m.len()) != item["size"].as_u64()
                || m.modified()?
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis() as u64
                    != item["time"].as_u64().unwrap_or_default()))
    {
        return Err("Объект изменился после сканирования. Обновите карту.".into());
    }
    let full = display_path(&path)?;
    if write && !allow_root && m.is_dir() {
        let home = std::env::var_os("USERPROFILE").map(PathBuf::from);
        if home.as_ref().is_some_and(|h| h.starts_with(&full))
            || (full.components().count() <= 4
                && full.to_string_lossy().to_lowercase().contains("\\users"))
        {
            return Err("Защищённая папка профиля Windows.".into());
        }
    }
    Ok(full)
}
fn display_path(p: &Path) -> Result<PathBuf> {
    let text = p.to_str().ok_or("Неподдерживаемое имя")?;
    let clean = text.strip_prefix(r"\\?\").unwrap_or(text);
    if clean.as_bytes().get(1) != Some(&b':') {
        return Err("Доступны только локальные диски.".into());
    }
    Ok(PathBuf::from(clean))
}
unsafe fn shell_item(p: &Path) -> Result<IShellItem> {
    Ok(SHCreateItemFromParsingName(
        &HSTRING::from(p.as_os_str()),
        None,
    )?)
}
fn encode(buf: &[u8]) -> String {
    let abc = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(buf.len().div_ceil(3) * 4);
    for chunk in buf.chunks(3) {
        let t = ((chunk[0] as usize) << 16)
            | ((chunk.get(1).copied().unwrap_or(0) as usize) << 8)
            | chunk.get(2).copied().unwrap_or(0) as usize;
        for i in 0..4 {
            out.push(if i > chunk.len() {
                '='
            } else {
                abc[(t >> (18 - 6 * i)) & 63] as char
            })
        }
    }
    out
}
pub unsafe fn execute(hwnd: HWND, roots: &Roots, v: &Value) -> Result<Value> {
    use std::io::Read;
    let op = v["op"].as_str().ok_or("Нет операции")?;
    let writing = matches!(op, "move" | "rename" | "trash" | "mkdir");
    let items = v["items"].as_array().ok_or("Выберите файлы.")?;
    if items.len() > 256 || (items.is_empty() && op != "mkdir") {
        return Err("Выберите от 1 до 256 объектов.".into());
    }
    let files: Vec<_> = items
        .iter()
        .map(|n| checked(roots, n, writing, false))
        .collect::<Result<_>>()?;
    match op {
        "open" => {
            let path = &files[0];
            let extension = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or_default()
                .to_ascii_lowercase();
            if !path.is_file()
                || !matches!(
                    extension.as_str(),
                    "txt"
                        | "pdf"
                        | "rtf"
                        | "docx"
                        | "xlsx"
                        | "pptx"
                        | "odt"
                        | "ods"
                        | "jpg"
                        | "jpeg"
                        | "png"
                        | "bmp"
                        | "heic"
                        | "gif"
                        | "webp"
                        | "mp4"
                        | "mov"
                        | "mkv"
                        | "avi"
                        | "webm"
                        | "wav"
                        | "ogg"
                        | "mp3"
                        | "m4a"
                        | "flac"
                )
            {
                return Err("Для этого формата используйте Проводник Windows.".into());
            }
            let status = ShellExecuteW(
                Some(hwnd),
                w!("open"),
                &HSTRING::from(path.as_os_str()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            );
            if status.0 as usize <= 32 {
                return Err("Проверьте приложение по умолчанию для этого формата.".into());
            }
            return Ok(Value::Null);
        }
        "reveal" => {
            let pidl = ILCreateFromPathW(&HSTRING::from(files[0].as_os_str()));
            if pidl.is_null() {
                return Err("Не удалось открыть путь.".into());
            }
            let res = SHOpenFolderAndSelectItems(pidl, None, 0);
            CoTaskMemFree(Some(pidl.cast()));
            res?;
            return Ok(Value::Null);
        }
        "preview" => {
            let mut data = Vec::new();
            let cap = if v["text"] == true { 131072 } else { 16777216 };
            let f = fs::File::open(&files[0])?;
            if f.metadata()?.len() > cap && v["text"] != true {
                return Err("Предпросмотр медиа доступен до 16 МБ.".into());
            }
            f.take(cap).read_to_end(&mut data)?;
            return Ok(Value::String(encode(&data)));
        }
        "compare" if files.len() == 2 => {
            return Ok(json!(orbit_desktop::identical(&files[0], &files[1])?))
        }
        "move" | "copy" | "trash" | "rename" | "mkdir" => (),
        _ => return Err("Неизвестная команда.".into()),
    }
    let name = v["name"].as_str().unwrap_or("");
    if matches!(op, "rename" | "mkdir") {
        orbit_desktop::check_name(name)?;
    }
    let dest = if matches!(op, "copy" | "move" | "mkdir") {
        let p = checked(roots, &v["dest"], true, true)?;
        if !p.is_dir() {
            return Err("Выберите папку назначения.".into());
        }
        Some(p)
    } else {
        None
    };
    for (idx, p) in files.iter().enumerate() {
        if roots.values().any(|(r, _)| r.starts_with(p))
            || files
                .iter()
                .enumerate()
                .any(|(j, q)| j != idx && p.starts_with(q))
        {
            return Err("Вложенный выбор или корень источника.".into());
        }
        if let Some(ref d) = dest {
            if d.starts_with(p) || d.join(p.file_name().ok_or("Нет имени")?).try_exists()? {
                return Err("Папка вложена в исходную или имя уже занято.".into());
            }
        }
        if op == "rename" && p.with_file_name(name).try_exists()? {
            return Err("Имя уже занято.".into());
        }
        if op == "trash" {
            let volume = HSTRING::from(format!(
                "{}:\\",
                p.to_string_lossy().chars().next().unwrap()
            ));
            let mut info = SHQUERYRBINFO {
                cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32,
                ..Default::default()
            };
            if GetDriveTypeW(&volume) != 3 || SHQueryRecycleBinW(&volume, &mut info).is_err() {
                return Err("Корзина недоступна на этом диске.".into());
            }
        }
    }
    if op == "mkdir" {
        fs::create_dir(dest.unwrap().join(name))?;
        return Ok(Value::Null);
    }
    let job: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)?;
    job.SetOwnerWindow(hwnd)?;
    let mut flags = FOF_NOCONFIRMMKDIR | FOFX_ADDUNDORECORD | FOF_NO_CONNECTED_ELEMENTS;
    if op == "trash" {
        flags |= FOFX_RECYCLEONDELETE | FOF_ALLOWUNDO | FOF_WANTNUKEWARNING;
    }
    job.SetOperationFlags(flags)?;
    for p in &files {
        let src = shell_item(p)?;
        match op {
            "trash" => job.DeleteItem(&src, None)?,
            "rename" => job.RenameItem(&src, &HSTRING::from(name), None)?,
            "copy" => job.CopyItem(
                &src,
                &shell_item(dest.as_ref().unwrap())?,
                PCWSTR::null(),
                None,
            )?,
            "move" => job.MoveItem(
                &src,
                &shell_item(dest.as_ref().unwrap())?,
                PCWSTR::null(),
                None,
            )?,
            _ => unreachable!(),
        }
    }
    job.PerformOperations()?;
    if job.GetAnyOperationsAborted()?.as_bool() {
        return Err("Операция отменена или выполнена частично.".into());
    }
    Ok(Value::Null)
}
