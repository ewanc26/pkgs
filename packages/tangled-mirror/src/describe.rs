//! Shortening over-long descriptions with the `claude` CLI, cached by content hash.

use std::fs;
use std::path::{Path, PathBuf};

use crate::config::{DESC_MAX, REWRITE_MODEL};
use crate::proc::Runner;
use crate::util::{char_len, die, first_line_trimmed};

/// Where rewrites of one text are cached: `<cache>/rewrites/<key>.txt`, keyed by the
/// first 16 hex characters of the SHA-256 of the text (as the shell script did).
fn cache_path(runner: &Runner, cache: &Path, original: &str) -> PathBuf {
    let hash = runner.capture("shasum", &["-a", "256"], Some(original));
    if !hash.ok {
        die("cannot hash description");
    }
    let key: String = hash.stdout.chars().take(16).collect();
    cache.join("rewrites").join(format!("{key}.txt"))
}

/// A shortened description for `original`, or None if the rewrite failed or is not
/// a non-empty string of at most `DESC_MAX` characters.
pub fn shorten(runner: &Runner, cache: &Path, original: &str) -> Option<String> {
    let path = cache_path(runner, cache, original);
    if let Ok(cached) = fs::read_to_string(&path) {
        if !cached.trim().is_empty() {
            return Some(cached);
        }
    }

    let prompt = format!(
        "Rewrite this repository description so it is at most 130 characters. Keep the key facts. \
         Write a complete sentence or two, never truncated mid-word. Output only the new description, \
         nothing else. Description: {original}"
    );
    let out = runner.capture("claude", &["-p", "--model", REWRITE_MODEL, &prompt], None);
    if !out.ok {
        return None;
    }

    let text = first_line_trimmed(&out.stdout);
    let len = char_len(text);
    if len == 0 || len > DESC_MAX {
        return None;
    }

    if let Some(dir) = path.parent() {
        let _ = fs::create_dir_all(dir);
    }
    let _ = fs::write(&path, text);
    Some(text.to_owned())
}
