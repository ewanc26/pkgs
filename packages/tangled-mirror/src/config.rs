//! Fixed settings for the mirror.

/// GitHub account whose repositories are mirrored.
pub const GH_OWNER: &str = "ewanc26";

/// Tangled handle that owns the mirrored repositories.
pub const TANGLED_HANDLE: &str = "ewancroft.uk";

/// Host part of the git remote for a Tangled repository (`user@host:DID`).
pub const TANGLED_GIT_USER: &str = "ewancroft.uk@tangled.org";

/// DID whose `org.tangled.repo.declaration` records list the mirrored repositories.
pub const TANGLED_DID: &str = "did:plc:ofrbh253gwicbkc5nktqepol";

/// Tangled's description limit, in characters.
pub const DESC_MAX: usize = 140;

/// Model used to shorten over-long descriptions.
pub const REWRITE_MODEL: &str = "claude-haiku-5-5";

/// Directories searched first, ahead of the inherited PATH.
pub const EXTRA_PATH_DIRS: &[&str] = &["/opt/homebrew/bin", "/usr/local/bin"];

/// Mirror clones and description caches live under `$HOME/<CACHE_SUBDIR>`.
pub const CACHE_SUBDIR: &str = ".cache/tangled-mirror";

/// Seconds to wait after creating a repository, before the first push.
pub const CREATE_SETTLE_SECS: u64 = 5;

/// Atproto.md listing page size; the listing is not paginated past this.
pub const ATPROTO_PAGE_SIZE: usize = 100;
