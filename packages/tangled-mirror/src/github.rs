//! Listing the account's GitHub repositories that qualify for mirroring.

use crate::config::GH_OWNER;
use crate::proc::Runner;
use crate::util::die;

/// One qualifying repository, as GitHub describes it.
#[derive(Debug, Clone)]
pub struct Repo {
    pub name: String,
    /// "PUBLIC" or "PRIVATE".
    pub visibility: String,
    pub description: String,
    /// Comma-separated topic names.
    pub topics: String,
    pub homepage: String,
}

/// The jq filter from the shell script: keep repos that are neither archived nor forks,
/// and emit name, visibility, description, topics and homepage as tab-separated fields.
const FILTER: &str = r#".[] | select((.isArchived | not) and (.isFork | not)) | [.name, .visibility, (.description // ""), ((.repositoryTopics // []) | map(.name) | join(",")), (.homepageUrl // "")] | @tsv"#;

/// Qualifying repos for the account. Dies if GitHub cannot be read or returns nothing,
/// so a failed listing can never make the prune step delete everything.
pub fn list_qualifying(runner: &Runner) -> Vec<Repo> {
    let fields = "name,visibility,description,isArchived,isFork,repositoryTopics,homepageUrl";
    let out = runner.capture("gh", &["repo", "list", GH_OWNER, "--limit", "1000", "--json", fields, "-q", FILTER], None);
    if !out.ok {
        die("cannot list GitHub repos; aborting");
    }

    let repos: Vec<Repo> = out.stdout.lines().filter(|line| !line.is_empty()).map(parse_row).collect();
    if repos.is_empty() {
        die("GitHub returned no repos; aborting");
    }
    repos
}

/// Parse one tab-separated row. `@tsv` escapes tabs and newlines inside fields, so
/// splitting on tabs is safe. Missing trailing fields become empty strings.
fn parse_row(line: &str) -> Repo {
    let mut fields = line.split('\t').map(str::to_owned);
    let mut next = || fields.next().unwrap_or_default();
    Repo {
        name: next(),
        visibility: next(),
        description: next(),
        topics: next(),
        homepage: next(),
    }
}
