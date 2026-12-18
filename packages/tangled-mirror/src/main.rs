//! tangled-mirror: mirror every qualifying GitHub repo of the account to
//! tangled.org, then prune the Tangled repos that no longer qualify.
//!
//! Usage: `tangled-mirror [--dry-run] [REPO]`
//!
//! With REPO, only that repository is mirrored and nothing is pruned.
//! `--dry-run` logs the Tangled edits and pushes without performing them.

mod config;
mod describe;
mod github;
mod mirror;
mod proc;
mod prune;
mod tangled;
mod util;

use std::env;
use std::fs;
use std::process::ExitCode;
use std::time::Duration;

use config::{CREATE_SETTLE_SECS, EXTRA_PATH_DIRS, TANGLED_HANDLE};
use github::Repo;
use proc::Runner;
use tangled::Description;
use util::{char_len, die, log};

const USAGE: &str = "usage: tangled-mirror [--dry-run] [REPO]";

struct Args {
    dry_run: bool,
    only: Option<String>,
}

fn parse_args() -> Args {
    let mut dry_run = false;
    let mut only = None;
    for arg in env::args().skip(1) {
        match arg.as_str() {
            "--dry-run" => dry_run = true,
            "-h" | "--help" => {
                println!("{USAGE}");
                std::process::exit(0);
            }
            _ if only.is_none() => only = Some(arg),
            _ => die(USAGE),
        }
    }
    Args { dry_run, only }
}

/// Put the usual tool locations first on PATH, as the shell script did.
fn extend_path() {
    let mut dirs: Vec<String> = Vec::new();
    if let Some(home) = env::var_os("HOME") {
        dirs.push(format!("{}/.local/bin", home.to_string_lossy()));
    }
    dirs.extend(EXTRA_PATH_DIRS.iter().map(|d| (*d).to_owned()));
    if let Some(existing) = env::var_os("PATH") {
        dirs.push(existing.to_string_lossy().into_owned());
    }
    env::set_var("PATH", dirs.join(":"));
}

fn notify_login_expired() {
    let script = format!(
        "display notification \"Tangled login expired. Run: tangled auth login {TANGLED_HANDLE}\" with title \"Tangled mirror\""
    );
    let _ = std::process::Command::new("osascript").args(["-e", &script]).output();
}

/// Mirror one repository: create it if needed, sync its metadata, then push.
fn mirror_one(runner: &Runner, cache: &std::path::Path, repo: &Repo) {
    let visibility = if repo.visibility == "PRIVATE" { "private" } else { "public" };

    let mut description = Description::Set(&repo.description);
    let mut shortened: Option<String> = None;
    if char_len(&repo.description) > config::DESC_MAX {
        match describe::shorten(runner, cache, &repo.description) {
            Some(text) => {
                log(format_args!(
                    "rewrote over-long description to fit {} characters: {}",
                    config::DESC_MAX,
                    repo.name
                ));
                shortened = Some(text);
            }
            None => {
                log(format_args!(
                    "description over {} characters and rewrite failed, not synced: {}",
                    config::DESC_MAX,
                    repo.name
                ));
                description = Description::Skip;
            }
        }
    }
    if let Some(text) = shortened.as_deref() {
        description = Description::Set(text);
    }

    if !tangled::repo_exists(runner, &repo.name) {
        log(format_args!("creating {TANGLED_HANDLE}/{} ({visibility})", repo.name));
        let create_desc = match description {
            Description::Set(text) => Some(text),
            _ => None,
        };
        if !tangled::repo_create(runner, &repo.name, visibility, create_desc) {
            log(format_args!("create failed: {}", repo.name));
        }
        // Give the knot time to create the bare repo before the first push.
        if !runner.dry_run {
            std::thread::sleep(Duration::from_secs(CREATE_SETTLE_SECS));
        }
    }

    tangled::repo_edit(runner, &repo.name, description, &repo.homepage, &repo.topics);

    if !mirror::fetch(runner, cache, &repo.name) {
        return;
    }

    let Some(did) = tangled::repo_did(runner, &repo.name) else {
        log(format_args!("no DID for {}; skipping push", repo.name));
        return;
    };

    mirror::set_tangled_remote(runner, cache, &repo.name, &did);

    if mirror::push(runner, cache, &repo.name) {
        log(format_args!("ok: {} ({visibility})", repo.name));
    } else {
        log(format_args!("push failed: {}", repo.name));
    }
}

fn main() -> ExitCode {
    let args = parse_args();
    let runner = Runner { dry_run: args.dry_run };
    extend_path();

    let cache = util::cache_dir();
    if let Err(err) = fs::create_dir_all(&cache) {
        die(format_args!("cannot create {}: {err}", cache.display()));
    }

    if !tangled::auth_ok(&runner) {
        log(format_args!("tangled login missing or expired; run: tangled auth login {TANGLED_HANDLE}"));
        notify_login_expired();
        return ExitCode::FAILURE;
    }

    let repos = github::list_qualifying(&runner);

    for repo in &repos {
        if args.only.as_deref().is_some_and(|only| only != repo.name) {
            continue;
        }
        // Names starting with "." (such as .github) are not valid Tangled repo names.
        if repo.name.starts_with('.') {
            log(format_args!("skipping {} (not a tangled repo name)", repo.name));
            continue;
        }
        mirror_one(&runner, &cache, repo);
    }

    if args.only.is_none() {
        prune::prune_stale(&runner, &cache, &repos);
    }

    ExitCode::SUCCESS
}
