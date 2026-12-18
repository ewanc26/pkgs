//! Deleting Tangled repositories that no longer qualify on GitHub.

use std::path::Path;

use crate::config::{ATPROTO_PAGE_SIZE, TANGLED_DID, TANGLED_HANDLE};
use crate::github::Repo;
use crate::mirror;
use crate::proc::Runner;
use crate::tangled;
use crate::util::log;

/// The lowercased repo names the account declares on Tangled, from the atproto.md
/// listing of `org.tangled.repo.declaration` records. None if it cannot be read.
fn declared_names(runner: &Runner) -> Option<Vec<String>> {
    let url = format!("https://atproto.md/at://{TANGLED_DID}/org.tangled.repo.declaration?limit={ATPROTO_PAGE_SIZE}");
    let json = runner.capture("curl", &["-fsS", &url], None);
    if !json.ok {
        log("cannot list tangled repos via atproto.md; skipping prune");
        return None;
    }

    let names = runner.capture(
        "jq",
        &["-r", r#"(.records // [])[] | .uri | split("/") | last | ascii_downcase"#],
        Some(&json.stdout),
    );
    if !names.ok {
        log("cannot parse tangled repos from atproto.md; skipping prune");
        return None;
    }

    let names: Vec<String> = names.stdout.lines().map(str::trim).filter(|n| !n.is_empty()).map(str::to_owned).collect();
    if names.len() >= ATPROTO_PAGE_SIZE {
        log("warning: more than 100 repos; pagination not implemented");
    }
    Some(names)
}

/// Delete each declared Tangled repo that is not in `qualifying`, and forget its clone.
/// Does nothing if the atproto.md listing cannot be read or is empty.
pub fn prune_stale(runner: &Runner, cache: &Path, qualifying: &[Repo]) {
    let declared = match declared_names(runner) {
        Some(names) if !names.is_empty() => names,
        Some(_) => {
            log("atproto.md returned no tangled repos; skipping prune");
            return;
        }
        None => return,
    };

    for name in declared {
        let still_mirrored = qualifying.iter().any(|r| r.name.eq_ignore_ascii_case(&name));
        if still_mirrored {
            continue;
        }

        log(format_args!("pruning {TANGLED_HANDLE}/{name} (no longer mirrored)"));
        if tangled::repo_delete(runner, &name) {
            mirror::forget(cache, &name);
        } else {
            log(format_args!("prune failed: {name}"));
        }
    }
}
