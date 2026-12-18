//! The local mirror clones: fetch from GitHub, point at Tangled, push.

use std::path::{Path, PathBuf};

use crate::config::GH_OWNER;
use crate::proc::{Opts, Runner};
use crate::tangled;
use crate::util::log;

/// The cached clone for a repository.
pub fn clone_dir(cache: &Path, name: &str) -> PathBuf {
    cache.join(format!("{name}.git"))
}

/// Clone the GitHub repository into the cache, or update an existing clone.
/// Returns whether the clone is usable.
pub fn fetch(runner: &Runner, cache: &Path, name: &str) -> bool {
    let dir = clone_dir(cache, name);
    let dir_str = dir.to_string_lossy();
    let quiet = Opts { quiet: true, ..Opts::default() };

    if dir.is_dir() {
        let ok = runner.run("git", &["-C", &dir_str, "remote", "update", "--prune"], quiet).ok;
        if !ok {
            log(format_args!("fetch failed: {name}"));
        }
        return ok;
    }

    let url = format!("https://github.com/{GH_OWNER}/{name}.git");
    let ok = runner.run("git", &["clone", "--mirror", "-q", &url, &dir_str], quiet).ok;
    if !ok {
        log(format_args!("clone failed: {name}"));
        let _ = std::fs::remove_dir_all(&dir);
    }
    ok
}

/// Point the clone's `tangled` remote at the repository's DID, and set up git credentials.
pub fn set_tangled_remote(runner: &Runner, cache: &Path, name: &str, did: &str) {
    let dir = clone_dir(cache, name);
    let dir_str = dir.to_string_lossy();
    let quiet = Opts { quiet: true, ..Opts::default() };

    runner.run("git", &["-C", &dir_str, "remote", "remove", "tangled"], quiet);
    let url = tangled::git_remote_url(did);
    runner.run("git", &["-C", &dir_str, "remote", "add", "tangled", &url], quiet);
    tangled::setup_git(runner, &dir, name);
}

/// Push every ref to Tangled. Returns whether the push succeeded.
pub fn push(runner: &Runner, cache: &Path, name: &str) -> bool {
    let dir = clone_dir(cache, name);
    let dir_str = dir.to_string_lossy();
    runner
        .run(
            "git",
            &["-C", &dir_str, "push", "--mirror", "--quiet", "tangled"],
            Opts { quiet: true, mutating: true, ..Opts::default() },
        )
        .ok
}

/// Remove the cached clone of a repository that is no longer mirrored.
pub fn forget(cache: &Path, name: &str) {
    let _ = std::fs::remove_dir_all(clone_dir(cache, name));
}
