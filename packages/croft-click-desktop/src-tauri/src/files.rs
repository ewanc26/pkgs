//! Native file reading for exports and saving logs.
//!
//! The webview never gets path scope permissions: it hands us paths the user
//! picked or dropped, and we read only text export files with the expected
//! extension. Export contents stay in memory and are never written to disk.

use serde::Serialize;
use std::fs;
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
        return Err("that log is too large to save".to_string());
    }
    fs::write(&path, contents).map_err(|err| format!("could not save {path}: {err}"))
}
