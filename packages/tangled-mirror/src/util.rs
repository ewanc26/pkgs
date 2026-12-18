//! Logging, failure and text helpers.

use std::fmt::Display;
use std::path::PathBuf;

/// Print a line prefixed with the log tag.
pub fn log(message: impl Display) {
    println!("[tangled-mirror] {message}");
}

/// Print a fatal message to stderr and exit with status 1.
pub fn die(message: impl Display) -> ! {
    eprintln!("[tangled-mirror] {message}");
    std::process::exit(1);
}

/// Number of Unicode code points (what Python's `len()` counted in the shell script).
pub fn char_len(s: &str) -> usize {
    s.chars().count()
}

/// Trim the first line of `raw`, then surrounding spaces and tabs.
pub fn first_line_trimmed(raw: &str) -> &str {
    raw.lines().next().unwrap_or("").trim_matches([' ', '\t', '\r'])
}

/// The directory mirror clones and caches are kept in.
pub fn cache_dir() -> PathBuf {
    let home = std::env::var_os("HOME").unwrap_or_else(|| die("HOME is not set"));
    PathBuf::from(home).join(crate::config::CACHE_SUBDIR)
}
