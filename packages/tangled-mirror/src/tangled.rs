//! Operations on repositories on Tangled, through the `tangled` CLI.

use crate::config::{TANGLED_HANDLE, TANGLED_GIT_USER};
use crate::proc::{Opts, Runner};

/// How the description is handled when editing a repository.
#[derive(Clone, Copy)]
pub enum Description<'a> {
    /// Set it to this text.
    Set(&'a str),
    /// Leave it alone (the GitHub text was too long and could not be shortened).
    Skip,
}

/// Full `handle/name` form the CLI expects.
fn full_name(name: &str) -> String {
    format!("{TANGLED_HANDLE}/{name}")
}

/// Whether the tangled login is present and valid.
pub fn auth_ok(runner: &Runner) -> bool {
    let out = runner.run("tangled", &["auth", "status"], Opts { capture: true, merge_stderr: true, ..Opts::default() });
    out.ok && out.stdout.contains("valid")
}

/// Whether the repository already exists on Tangled.
pub fn repo_exists(runner: &Runner, name: &str) -> bool {
    let repo = full_name(name);
    runner.quiet("tangled", &["repo", "view", "-R", &repo])
}

/// Create the repository. Returns whether the CLI succeeded.
pub fn repo_create(runner: &Runner, name: &str, visibility: &str, description: Option<&str>) -> bool {
    let repo = full_name(name);
    let mut args = vec!["repo", "create", name, "--visibility", visibility];
    if let Some(desc) = description.filter(|d| !d.is_empty()) {
        args.extend(["-d", desc]);
    }
    args.extend(["-R", &repo]);
    runner.run("tangled", &args, Opts { quiet: true, mutating: true, ..Opts::default() }).ok
}

/// Sync metadata from GitHub: description, website and the full topic list.
/// Failures are ignored, as the shell script did.
pub fn repo_edit(runner: &Runner, name: &str, description: Description, website: &str, topics: &str) {
    let repo = full_name(name);
    let mut args: Vec<String> = vec!["repo".into(), "edit".into(), "-R".into(), repo];

    match description {
        Description::Set(text) if !text.is_empty() => {
            args.push("-d".into());
            args.push(text.into());
        }
        Description::Set(_) => args.push("--no-description".into()),
        Description::Skip => {}
    }

    if website.is_empty() {
        args.push("--no-website".into());
    } else {
        args.push("--website".into());
        args.push(website.into());
    }

    let topic_list: Vec<&str> = topics.split(',').filter(|t| !t.is_empty()).collect();
    if topic_list.is_empty() {
        args.push("--no-topics".into());
    } else {
        for topic in topic_list {
            args.push("--topic".into());
            args.push(topic.into());
        }
    }

    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    runner.run("tangled", &refs, Opts { quiet: true, mutating: true, ..Opts::default() });
}

/// The repository's DID, or None if the CLI fails or reports none.
pub fn repo_did(runner: &Runner, name: &str) -> Option<String> {
    let repo = full_name(name);
    let json = runner.capture("tangled", &["repo", "view", "-R", &repo, "-T", "json"], None);
    if !json.ok {
        return None;
    }
    let did = runner.capture("jq", &["-r", ".did // empty"], Some(&json.stdout));
    let did = did.stdout.trim().to_owned();
    (!did.is_empty()).then_some(did)
}

/// The git remote URL for a repository's DID.
pub fn git_remote_url(did: &str) -> String {
    format!("{TANGLED_GIT_USER}:{did}")
}

/// Delete the repository. Returns whether the CLI succeeded.
pub fn repo_delete(runner: &Runner, name: &str) -> bool {
    let repo = full_name(name);
    runner
        .run("tangled", &["repo", "delete", "-R", &repo, "--yes"], Opts { quiet: true, mutating: true, ..Opts::default() })
        .ok
}

/// Configure git credentials for the repository, from inside its mirror clone.
pub fn setup_git(runner: &Runner, dir: &std::path::Path, name: &str) {
    let repo = full_name(name);
    runner.run("tangled", &["auth", "setup-git", "-R", &repo], Opts { cwd: Some(dir), quiet: true, ..Opts::default() });
}
