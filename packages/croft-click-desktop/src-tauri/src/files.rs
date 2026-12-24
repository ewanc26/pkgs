//! Native file reading for exports and saving logs.
//!
//! The webview never gets path scope permissions: it hands us paths the user
//! picked or dropped, and we read only text export files with the expected
//! extension. Export contents stay in memory and are never written to disk.

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const MAX_FILES: usize = 2000;
const MAX_TOTAL_BYTES: u64 = 512 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportFile {
    path: String,
    name: String,
    text: String,
    size: u64,
    last_modified: u64,
}

fn has_extension(path: &Path, extensions: &[String]) -> bool {
    let Some(ext) = path.extension().and_then(|ext| ext.to_str()) else {
        return false;
    };
    extensions.iter().any(|allowed| allowed.eq_ignore_ascii_case(ext))
}

fn collect_dir(
    dir: &Path,
    extensions: &[String],
    out: &mut Vec<PathBuf>,
    depth: usize,
) -> Result<(), String> {
    if depth > 12 {
        return Ok(());
    }
    let mut entries: Vec<_> = fs::read_dir(dir)
        .map_err(|err| format!("could not open folder {}: {err}", dir.display()))?
        .filter_map(Result::ok)
        .collect();
    entries.sort_by_key(|entry| entry.file_name());

    for entry in entries {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            collect_dir(&path, extensions, out, depth + 1)?;
        } else if meta.is_file() && has_extension(&path, extensions) {
            if out.len() >= MAX_FILES {
                return Err(format!(
                    "that folder has more than {MAX_FILES} matching files; choose a smaller folder or select the files directly"
                ));
            }
            out.push(path);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn read_export_files(paths: Vec<String>, extensions: Vec<String>) -> Result<Vec<ExportFile>, String> {
    if paths.is_empty() {
        return Ok(Vec::new());
    }
    if extensions.is_empty() {
        return Err("no file type was expected".to_string());
    }
    let extensions: Vec<String> = extensions
        .into_iter()
        .map(|ext| ext.trim_start_matches('.').to_ascii_lowercase())
        .collect();

    let mut files: Vec<PathBuf> = Vec::new();
    for raw in &paths {
        let path = PathBuf::from(raw);
        let meta = fs::metadata(&path).map_err(|err| format!("could not open {}: {err}", path.display()))?;
        if meta.is_dir() {
            collect_dir(&path, &extensions, &mut files, 0)?;
        } else if meta.is_file() {
            if !has_extension(&path, &extensions) {
                let name = path
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_else(|| path.display().to_string());
                return Err(format!(
                    "{name} is not a {} file",
                    extensions
                        .iter()
                        .map(|ext| format!(".{ext}"))
                        .collect::<Vec<_>>()
                        .join(" or ")
                ));
            }
            files.push(path);
        } else {
            return Err(format!("{} is not a regular file or folder", path.display()));
        }
    }

    let mut total_bytes: u64 = 0;
    let mut out = Vec::with_capacity(files.len());
    for path in files {
        let meta = fs::metadata(&path).map_err(|err| format!("could not open {}: {err}", path.display()))?;
        if meta.len() > MAX_TOTAL_BYTES || total_bytes.saturating_add(meta.len()) > MAX_TOTAL_BYTES {
            return Err("those export files are larger than 512 MB; try importing a smaller export".to_string());
        }
        total_bytes = total_bytes.saturating_add(meta.len());

        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| "export".to_string());
        let text = fs::read_to_string(&path)
            .map_err(|err| format!("could not read {name} as UTF-8 text: {err}"))?;
        let last_modified = meta
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_millis() as u64)
            .unwrap_or(0);
        out.push(ExportFile {
            path: path.display().to_string(),
            name,
            text,
            size: meta.len(),
            last_modified,
        });
    }
    Ok(out)
}

#[tauri::command]
pub fn write_text_file(path: String, contents: String) -> Result<(), String> {
    if contents.len() > 64 * 1024 * 1024 {
        return Err("that file is too large to save".to_string());
    }
    fs::write(&path, contents).map_err(|err| format!("could not save {path}: {err}"))
}

const ARCHIVE_EXTENSIONS: [&str; 5] = ["zip", "png", "apng", "gif", "webp"];
const MAX_ARCHIVE_BYTES: u64 = 256 * 1024 * 1024;

fn read_archive(path: &Path) -> Result<Vec<u8>, String> {
    let extensions: Vec<String> = ARCHIVE_EXTENSIONS.iter().map(|ext| ext.to_string()).collect();
    if !has_extension(path, &extensions) {
        return Err("choose a ZIP, PNG, GIF or WebP file".to_string());
    }
    let meta = fs::metadata(path).map_err(|err| format!("could not open {}: {err}", path.display()))?;
    if !meta.is_file() {
        return Err(format!("{} is not a regular file", path.display()));
    }
    if meta.len() > MAX_ARCHIVE_BYTES {
        return Err("that file is larger than 256 MB".to_string());
    }
    fs::read(path).map_err(|err| format!("could not read {}: {err}", path.display()))
}

/// The bytes of a ZIP or image the user picked, sent to the webview unencoded.
#[tauri::command]
pub async fn read_archive_file(path: String) -> Result<tauri::ipc::Response, String> {
    read_archive(Path::new(&path)).map(tauri::ipc::Response::new)
}

#[derive(Deserialize)]
pub struct MarkdownFile {
    name: String,
    contents: String,
}

#[derive(Serialize)]
pub struct MarkdownWrite {
    written: Vec<String>,
    /// Names already in the folder, which are left as they are.
    skipped: Vec<String>,
}

/// A single `.md` file name with no path in it. Names come from remote record keys.
fn is_markdown_name(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".md") else {
        return false;
    };
    let base = stem.split('.').next().unwrap_or("").to_ascii_lowercase();
    let numbered = |prefix: &str| {
        base.strip_prefix(prefix)
            .is_some_and(|rest| rest.len() == 1 && rest.bytes().all(|b| b.is_ascii_digit()))
    };
    !stem.is_empty()
        && !stem.starts_with('.')
        && stem
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._~-".contains(&b))
        && !matches!(base.as_str(), "con" | "prn" | "aux" | "nul")
        && !numbered("com")
        && !numbered("lpt")
}

/// Write Markdown files into a folder the user chose, never replacing a file.
#[tauri::command]
pub fn write_markdown_files(dir: String, files: Vec<MarkdownFile>) -> Result<MarkdownWrite, String> {
    let dir = PathBuf::from(dir);
    if !dir.is_dir() {
        return Err(format!("{} is not a folder", dir.display()));
    }
    // Check everything first so a bad entry writes nothing.
    let mut total: usize = 0;
    for file in &files {
        if !is_markdown_name(&file.name) {
            return Err(format!("{} is not a safe Markdown file name", file.name));
        }
        total = total.saturating_add(file.contents.len());
    }
    if total as u64 > MAX_TOTAL_BYTES {
        return Err("those documents are too large to save".to_string());
    }

    let mut result = MarkdownWrite {
        written: Vec::new(),
        skipped: Vec::new(),
    };
    for file in files {
        let path = dir.join(&file.name);
        match fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut out) => {
                if let Err(err) = out.write_all(file.contents.as_bytes()) {
                    // A part-written file would be skipped, not repaired, next time.
                    drop(out);
                    let _ = fs::remove_file(&path);
                    return Err(format!(
                        "could not save {} ({} files were saved before it): {err}",
                        path.display(),
                        result.written.len()
                    ));
                }
                result.written.push(file.name);
            }
            Err(err) if err.kind() == ErrorKind::AlreadyExists => result.skipped.push(file.name),
            Err(err) => {
                return Err(format!(
                    "could not save {} ({} files were saved before it): {err}",
                    path.display(),
                    result.written.len()
                ))
            }
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(name: &str, contents: &str) -> MarkdownFile {
        MarkdownFile {
            name: name.to_string(),
            contents: contents.to_string(),
        }
    }

    fn scratch(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "croft-click-markdown-{label}-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn reads_only_zips_and_images() {
        let dir = scratch("archive");
        fs::write(dir.join("a.ZIP"), [1u8, 2, 3]).unwrap();
        fs::write(dir.join("a.txt"), "secret").unwrap();
        fs::create_dir(dir.join("d.zip")).unwrap();
        assert_eq!(read_archive(&dir.join("a.ZIP")).unwrap(), [1, 2, 3]);
        assert!(read_archive(&dir.join("a.txt")).is_err());
        assert!(read_archive(&dir.join("d.zip")).is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn rejects_paths_hidden_and_reserved_names() {
        for name in ["../a.md", "a/b.md", "a\\b.md", ".md", ".a.md", "a.txt", "c:a.md", "nul.md", "COM1.md"] {
            assert!(!is_markdown_name(name), "{name} should be rejected");
        }
        assert!(is_markdown_name("3mfyq5mpohw25.md"));
        assert!(is_markdown_name("console.md"));
    }

    #[test]
    fn never_replaces_an_existing_file() {
        let dir = scratch("keep");
        fs::write(dir.join("a.md"), "mine").unwrap();
        let result = write_markdown_files(
            dir.display().to_string(),
            vec![file("a.md", "theirs"), file("b.md", "new")],
        )
        .unwrap();
        assert_eq!(result.written, ["b.md"]);
        assert_eq!(result.skipped, ["a.md"]);
        assert_eq!(fs::read_to_string(dir.join("a.md")).unwrap(), "mine");
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn writes_nothing_when_any_name_is_unsafe() {
        let dir = scratch("unsafe");
        let result = write_markdown_files(
            dir.display().to_string(),
            vec![file("a.md", "x"), file("../b.md", "x")],
        );
        assert!(result.is_err());
        assert!(!dir.join("a.md").exists());
        let _ = fs::remove_dir_all(dir);
    }
}
