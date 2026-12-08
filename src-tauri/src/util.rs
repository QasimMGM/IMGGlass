// Small helper functions with no external dependencies (so they can be unit-tested alone).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// Decode a string produced by JavaScript's encodeURIComponent.
pub fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push(h * 16 + l);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

/// Return a path inside `dir` for `name` that does not exist yet
/// (adds " - Copy", " - Copy (2)", ... when needed).
pub fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let candidate = dir.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let p = Path::new(name);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or(name);
    let ext = p.extension().and_then(|s| s.to_str());
    let mut n = 1;
    loop {
        let label = if n == 1 {
            " - Copy".to_string()
        } else {
            format!(" - Copy ({})", n)
        };
        let file = match ext {
            Some(e) => format!("{}{}.{}", stem, label, e),
            None => format!("{}{}", stem, label),
        };
        let c = dir.join(file);
        if !c.exists() {
            return c;
        }
        n += 1;
    }
}

/// Copy a file or a whole folder.
pub fn copy_recursively(src: &Path, dst: &Path) -> io::Result<()> {
    if src.is_dir() {
        fs::create_dir_all(dst)?;
        for entry in fs::read_dir(src)? {
            let entry = entry?;
            copy_recursively(&entry.path(), &dst.join(entry.file_name()))?;
        }
        Ok(())
    } else {
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::copy(src, dst).map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_ascii_and_utf8() {
        assert_eq!(percent_decode("C%3A%5Cimg%5Ca%20b.jpg"), "C:\\img\\a b.jpg");
        // "صورة" encoded by encodeURIComponent
        assert_eq!(
            percent_decode("%D8%B5%D9%88%D8%B1%D8%A9.png"),
            "صورة.png"
        );
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz"), "%zz");
        assert_eq!(percent_decode("%4"), "%4");
    }

    #[test]
    fn unique_names() {
        let dir = std::env::temp_dir().join("pv_unique_test");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let first = unique_path(&dir, "a.jpg");
        assert_eq!(first, dir.join("a.jpg"));
        fs::write(dir.join("a.jpg"), b"x").unwrap();
        let second = unique_path(&dir, "a.jpg");
        assert_eq!(second, dir.join("a - Copy.jpg"));
        fs::write(&second, b"x").unwrap();
        let third = unique_path(&dir, "a.jpg");
        assert_eq!(third, dir.join("a - Copy (2).jpg"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn copies_folders() {
        let base = std::env::temp_dir().join("pv_copy_test");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("src/sub")).unwrap();
        fs::write(base.join("src/sub/f.txt"), b"hello").unwrap();
        copy_recursively(&base.join("src"), &base.join("dst")).unwrap();
        assert_eq!(fs::read(base.join("dst/sub/f.txt")).unwrap(), b"hello");
        let _ = fs::remove_dir_all(&base);
    }
}
