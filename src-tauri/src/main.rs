// Hide the extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod util;

use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::time::UNIX_EPOCH;

#[derive(Serialize)]
struct DirEntryInfo {
    name: String,
    path: String,
    is_dir: bool,
    size: u64,
    modified: u64,
    ext: String,
}

#[derive(Serialize)]
struct DriveInfo {
    path: String,
    name: String,
    total: u64,
    free: u64,
}

#[derive(Serialize)]
struct FileInfo {
    size: u64,
    modified: u64,
    created: u64,
}

#[derive(Serialize)]
struct ExifItem {
    tag: String,
    value: String,
}

fn secs(t: std::io::Result<std::time::SystemTime>) -> u64 {
    t.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(windows)]
fn is_hidden(meta: &fs::Metadata, _name: &str) -> bool {
    use std::os::windows::fs::MetadataExt;
    // 0x2 = hidden, 0x4 = system
    meta.file_attributes() & 0x6 != 0
}

#[cfg(not(windows))]
fn is_hidden(_meta: &fs::Metadata, name: &str) -> bool {
    name.starts_with('.')
}

#[cfg(windows)]
fn drives_impl() -> Vec<DriveInfo> {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetLogicalDrives() -> u32;
        fn GetDiskFreeSpaceExW(dir: *const u16, avail: *mut u64, total: *mut u64, free: *mut u64) -> i32;
    }
    let mask = unsafe { GetLogicalDrives() };
    let mut v = Vec::new();
    for i in 0..26u32 {
        if mask & (1 << i) != 0 {
            let letter = (b'A' + i as u8) as char;
            let root = format!("{}:\\", letter);
            let wide: Vec<u16> = root.encode_utf16().chain(std::iter::once(0)).collect();
            let (mut avail, mut total, mut free) = (0u64, 0u64, 0u64);
            let ok = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut avail, &mut total, &mut free) };
            if ok == 0 {
                total = 0;
                avail = 0;
            }
            v.push(DriveInfo {
                path: root,
                name: format!("{}:", letter),
                total,
                free: avail,
            });
        }
    }
    v
}

#[cfg(not(windows))]
fn drives_impl() -> Vec<DriveInfo> {
    vec![DriveInfo {
        path: "/".to_string(),
        name: "/".to_string(),
        total: 0,
        free: 0,
    }]
}

#[cfg(windows)]
fn open_impl(target: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("cmd")
        .args(["/C", "start", "", target])
        .creation_flags(0x0800_0000)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(not(windows))]
fn open_impl(_target: &str) -> Result<(), String> {
    Err("not supported on this platform".to_string())
}

/// Runs one of the bundled Windows PowerShell helper scripts and returns the text it wrote.
#[cfg(windows)]
fn run_ps_blocking(script: String, args: Vec<String>) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    let src: &str = match script.as_str() {
        "ocr" => include_str!("../scripts/ocr.ps1"),
        "capture" => include_str!("../scripts/capture.ps1"),
        "download" => include_str!("../scripts/download.ps1"),
        _ => return Err("unknown script".to_string()),
    };
    let dir = std::env::temp_dir();
    let stamp = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let script_path = dir.join(format!("pv_{}_{}.ps1", script, stamp));
    let out_path = dir.join(format!("pv_{}_{}.txt", script, stamp));
    // UTF-8 with BOM so that Windows PowerShell reads the file correctly
    let mut data: Vec<u8> = vec![0xEF, 0xBB, 0xBF];
    data.extend_from_slice(src.as_bytes());
    fs::write(&script_path, data).map_err(|e| e.to_string())?;
    let output = std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
        ])
        .arg(&script_path)
        .arg(&out_path)
        .args(&args)
        .creation_flags(0x0800_0000)
        .output();
    let _ = fs::remove_file(&script_path);
    let output = output.map_err(|e| e.to_string())?;
    let text = fs::read(&out_path).ok().map(|b| {
        String::from_utf8_lossy(&b)
            .trim_start_matches('\u{feff}')
            .to_string()
    });
    let _ = fs::remove_file(&out_path);
    match text {
        Some(t) => Ok(t),
        None => Err(String::from_utf8_lossy(&output.stderr).to_string()),
    }
}

#[cfg(not(windows))]
fn run_ps_blocking(_script: String, _args: Vec<String>) -> Result<String, String> {
    Err("This feature works on Windows only".to_string())
}

#[tauri::command]
async fn run_ps(script: String, args: Vec<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || run_ps_blocking(script, args))
        .await
        .map_err(|e| e.to_string())?
}

/// Files passed on the command line (when the user double-clicks an image).
#[tauri::command]
fn get_launch_args() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|a| !a.starts_with("--"))
        .collect()
}

#[tauri::command]
async fn list_dir(path: String) -> Result<Vec<DirEntryInfo>, String> {
    let rd = fs::read_dir(&path).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for entry in rd {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let name = entry.file_name().to_string_lossy().to_string();
        if is_hidden(&meta, &name) {
            continue;
        }
        let p = entry.path();
        let ext = p
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        out.push(DirEntryInfo {
            name,
            path: p.to_string_lossy().to_string(),
            is_dir: meta.is_dir(),
            size: meta.len(),
            modified: secs(meta.modified()),
            ext,
        });
    }
    Ok(out)
}

#[tauri::command]
async fn list_drives() -> Vec<DriveInfo> {
    drives_impl()
}

#[tauri::command]
async fn read_file(path: String) -> Result<tauri::ipc::Response, String> {
    let data = fs::read(&path).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(data))
}

/// Raw body = file bytes, header "x-path" = encodeURIComponent(path)
#[tauri::command]
async fn write_file(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let data = match request.body() {
        tauri::ipc::InvokeBody::Raw(d) => d,
        _ => return Err("missing data".to_string()),
    };
    let raw_path = request
        .headers()
        .get("x-path")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "missing path".to_string())?;
    let path = util::percent_decode(raw_path);
    if let Some(parent) = PathBuf::from(&path).parent() {
        if !parent.as_os_str().is_empty() {
            let _ = fs::create_dir_all(parent);
        }
    }
    fs::write(&path, data).map_err(|e| e.to_string())
}

#[tauri::command]
async fn file_info(path: String) -> Result<FileInfo, String> {
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    Ok(FileInfo {
        size: meta.len(),
        modified: secs(meta.modified()),
        created: secs(meta.created()),
    })
}

#[tauri::command]
async fn read_exif(path: String) -> Result<Vec<ExifItem>, String> {
    let file = fs::File::open(&path).map_err(|e| e.to_string())?;
    let mut reader = std::io::BufReader::new(file);
    let exif = match exif::Reader::new().read_from_container(&mut reader) {
        Ok(e) => e,
        Err(_) => return Ok(Vec::new()),
    };
    let mut out = Vec::new();
    for f in exif.fields() {
        if f.ifd_num != exif::In::PRIMARY {
            continue;
        }
        out.push(ExifItem {
            tag: f.tag.to_string(),
            value: f.display_value().with_unit(&exif).to_string(),
        });
    }
    Ok(out)
}

/// The small preview picture stored inside most camera / phone JPEG photos (read in a moment, no decoding of the
/// big picture). Result: first byte = EXIF orientation (1-8), the rest = the small JPEG.
#[tauri::command]
async fn read_thumb(path: String) -> Result<tauri::ipc::Response, String> {
    let file = fs::File::open(&path).map_err(|e| e.to_string())?;
    let mut reader = std::io::BufReader::new(file);
    let exif = exif::Reader::new()
        .read_from_container(&mut reader)
        .map_err(|e| e.to_string())?;
    let off = exif
        .get_field(exif::Tag::JPEGInterchangeFormat, exif::In::THUMBNAIL)
        .and_then(|f| f.value.get_uint(0))
        .ok_or_else(|| "no thumbnail".to_string())? as usize;
    let len = exif
        .get_field(exif::Tag::JPEGInterchangeFormatLength, exif::In::THUMBNAIL)
        .and_then(|f| f.value.get_uint(0))
        .ok_or_else(|| "no thumbnail".to_string())? as usize;
    let buf = exif.buf();
    if len < 100 || off.checked_add(len).map_or(true, |end| end > buf.len()) {
        return Err("bad thumbnail".to_string());
    }
    let orient = exif
        .get_field(exif::Tag::Orientation, exif::In::PRIMARY)
        .and_then(|f| f.value.get_uint(0))
        .unwrap_or(1) as u8;
    let mut out = Vec::with_capacity(len + 1);
    out.push(orient);
    out.extend_from_slice(&buf[off..off + len]);
    Ok(tauri::ipc::Response::new(out))
}

/// Fast preview for navigating JPEGs: decodes the picture already reduced (JPEG scaling by 1/2, 1/4 or 1/8)
/// to about the size of the screen. Result: width u32, height u32, EXIF orientation u32 (all little endian),
/// then width*height*4 bytes of RGBA. The page applies the orientation. Any error makes the page use the normal path.
#[tauri::command]
async fn read_preview(path: String, max_w: u32, max_h: u32) -> Result<tauri::ipc::Response, String> {
    let orient: u32 = (|| {
        let f = fs::File::open(&path).ok()?;
        let mut r = std::io::BufReader::new(f);
        let ex = exif::Reader::new().read_from_container(&mut r).ok()?;
        ex.get_field(exif::Tag::Orientation, exif::In::PRIMARY).and_then(|f| f.value.get_uint(0))
    })()
    .unwrap_or(1);
    let (rw, rh) = if orient >= 5 && orient <= 8 { (max_h, max_w) } else { (max_w, max_h) };
    let file = fs::File::open(&path).map_err(|e| e.to_string())?;
    let mut dec = jpeg_decoder::Decoder::new(std::io::BufReader::new(file));
    let rw = rw.clamp(1, 65535) as u16;
    let rh = rh.clamp(1, 65535) as u16;
    let (w, h) = dec.scale(rw, rh).map_err(|e| e.to_string())?;
    let pixels = dec.decode().map_err(|e| e.to_string())?;
    let n = (w as usize) * (h as usize);
    let fmt = dec.info().ok_or_else(|| "no info".to_string())?.pixel_format;
    let mut out: Vec<u8> = Vec::with_capacity(12 + n * 4);
    out.extend_from_slice(&(w as u32).to_le_bytes());
    out.extend_from_slice(&(h as u32).to_le_bytes());
    out.extend_from_slice(&orient.to_le_bytes());
    match fmt {
        jpeg_decoder::PixelFormat::RGB24 => {
            if pixels.len() < n * 3 {
                return Err("size mismatch".to_string());
            }
            for px in pixels.chunks_exact(3).take(n) {
                out.extend_from_slice(&[px[0], px[1], px[2], 255]);
            }
        }
        jpeg_decoder::PixelFormat::L8 => {
            if pixels.len() < n {
                return Err("size mismatch".to_string());
            }
            for &g in pixels.iter().take(n) {
                out.extend_from_slice(&[g, g, g, 255]);
            }
        }
        _ => return Err("unsupported colour format".to_string()),
    }
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command]
async fn copy_paths(paths: Vec<String>, dest: String, move_files: bool) -> Result<Vec<String>, String> {
    let dest_dir = PathBuf::from(&dest);
    if !dest_dir.is_dir() {
        return Err("destination is not a folder".to_string());
    }
    let mut result = Vec::new();
    for p in paths {
        let src = PathBuf::from(&p);
        let name = match src.file_name() {
            Some(n) => n.to_string_lossy().to_string(),
            None => continue,
        };
        if move_files && src.parent() == Some(dest_dir.as_path()) {
            result.push(p.clone());
            continue;
        }
        let target = util::unique_path(&dest_dir, &name);
        if src.is_dir() && target.starts_with(&src) {
            return Err("cannot copy a folder into itself".to_string());
        }
        if move_files {
            if fs::rename(&src, &target).is_err() {
                util::copy_recursively(&src, &target).map_err(|e| e.to_string())?;
                let removed = if src.is_dir() {
                    fs::remove_dir_all(&src)
                } else {
                    fs::remove_file(&src)
                };
                removed.map_err(|e| e.to_string())?;
            }
        } else {
            util::copy_recursively(&src, &target).map_err(|e| e.to_string())?;
        }
        result.push(target.to_string_lossy().to_string());
    }
    Ok(result)
}

/// Copies everything inside `src` into `dest` (created if needed), overwriting files with the same name.
/// Returns how many top-level items were copied. Used for backing up / restoring the AI model files.
#[tauri::command]
async fn copy_contents(src: String, dest: String) -> Result<usize, String> {
    let s = PathBuf::from(&src);
    let d = PathBuf::from(&dest);
    if !s.is_dir() {
        return Err("source is not a folder".to_string());
    }
    if d.starts_with(&s) {
        return Err("cannot copy a folder into itself".to_string());
    }
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let mut n = 0usize;
    for entry in fs::read_dir(&s).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        util::copy_recursively(&entry.path(), &d.join(entry.file_name())).map_err(|e| e.to_string())?;
        n += 1;
    }
    Ok(n)
}

/// Moves items to the Recycle Bin (never deletes permanently).
#[tauri::command]
async fn delete_paths(paths: Vec<String>) -> Result<(), String> {
    for p in paths {
        trash::delete(&p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn create_dir(path: String) -> Result<(), String> {
    fs::create_dir_all(&path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn rename_path(from: String, to: String) -> Result<(), String> {
    fs::rename(&from, &to).map_err(|e| e.to_string())
}

/// Opens a web address or a Windows settings page.
#[tauri::command]
fn open_system(target: String) -> Result<(), String> {
    let ok = target.starts_with("https://")
        || target.starts_with("http://")
        || target.starts_with("ms-settings:");
    if !ok {
        return Err("target not allowed".to_string());
    }
    open_impl(&target)
}

/// Opens an existing folder in Windows Explorer.
#[cfg(windows)]
fn open_folder_impl(p: &std::path::Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("explorer")
        .arg(p)
        .creation_flags(0x0800_0000)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(not(windows))]
fn open_folder_impl(_p: &std::path::Path) -> Result<(), String> {
    Err("not supported on this platform".to_string())
}

#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !p.is_dir() {
        return Err("not a folder".to_string());
    }
    open_folder_impl(&p)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // The window starts hidden (the page shows it when ready). Safety net: show it anyway after a few seconds.
            use tauri::Manager;
            if let Some(w) = app.get_webview_window("main") {
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(6));
                    let _ = w.show();
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_launch_args,
            list_dir,
            list_drives,
            read_file,
            write_file,
            file_info,
            read_exif,
            read_thumb,
            read_preview,
            copy_paths,
            copy_contents,
            delete_paths,
            create_dir,
            rename_path,
            open_system,
            open_folder,
            run_ps
        ])
        .run(tauri::generate_context!())
        .expect("error while running IMGGlass");
}
