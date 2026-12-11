#!/usr/bin/env bash
# release.sh — build and publish packages, optionally bumping their versions
# first, then optionally update downstream consumers.
#
# Usage:
#   ./release.sh [options] <package-name> [package-name ...]
#   ./release.sh [options] --all
#   ./release.sh [options] --unpublished
#
# Options:
#   -b, --bump <patch|minor|major|none>  Version bump type (default: patch);
#                                    none publishes the version in package.json
#       --no-bump                    Same as --bump none
#   -a, --all                        Every public package in packages/
#   -u, --unpublished                Every public package whose version isn't on
#                                    npm yet, as it is (implies --bump none)
#   -d, --downstream <dir> [dir...]  Paths to run `pnpm install` in after publish
#   -g, --github-release             After each publish, commit the version bump
#                                    (if any), tag <package>/v<version> and create
#                                    a GitHub release. Needs a clean working tree
#                                    and `gh`; pushes only the tag, not the branch
#   -w, --wait <seconds>             Registry propagation wait (default: 10)
#   -n, --dry-run                    Print what would happen without doing it
#   -h, --help                       Show this help
#
# Package names can be short ("ui", "atproto") or scoped ("@ewanc26/ui").
# They are matched against the `name` field in each packages/*/package.json.
# Packages are published in dependency order, so a package goes out after the
# workspace packages it depends on. Without a bump, a version that is already
# on npm is skipped, so a release that stopped partway can be run again.
#
# Examples:
#   ./release.sh ui
#   ./release.sh --bump minor ui atproto
#   ./release.sh --bump patch ui --downstream ../website
#   ./release.sh --no-bump malachite tui
#   ./release.sh --github-release ui
#   ./release.sh --unpublished --dry-run

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACKAGES_DIR="$SCRIPT_DIR/packages"

# ── Defaults ──────────────────────────────────────────────────────────────────
BUMP="patch"
BUMP_SET=false
SELECT=""        # "", "all" or "unpublished"
DOWNSTREAM=()
WAIT=10
DRY_RUN=false
GITHUB_RELEASE=false
TARGETS=()

# ── Colours ───────────────────────────────────────────────────────────────────
bold="\033[1m"
green="\033[32m"
yellow="\033[33m"
red="\033[31m"
reset="\033[0m"

info()    { echo -e "${bold}  →${reset} $*"; }
success() { echo -e "${green}  ✓${reset} $*"; }
warn()    { echo -e "${yellow}  ⚠${reset} $*"; }
die()     { echo -e "${red}  ✗${reset} $*" >&2; exit 1; }
dryrun()  { echo -e "${yellow}  [dry-run]${reset} $*"; }

# ── Argument parsing ──────────────────────────────────────────────────────────
while [[ $# -gt 0 ]]; do
  case "$1" in
    -b|--bump)
      [[ $# -ge 2 ]] || die "--bump needs a value"
      BUMP="$2"; BUMP_SET=true; shift 2
      [[ "$BUMP" =~ ^(patch|minor|major|none)$ ]] || die "Invalid bump type: $BUMP"
      ;;
    --no-bump)
      BUMP="none"; BUMP_SET=true; shift
      ;;
    -a|--all)
      SELECT="all"; shift
      ;;
    -u|--unpublished)
      SELECT="unpublished"; shift
      ;;
    -d|--downstream)
      shift
      while [[ $# -gt 0 && ! "$1" =~ ^- ]]; do
        if [[ "$1" == */* || "$1" == .* || -d "$1" ]]; then
          DOWNSTREAM+=("$1"); shift
        else
          break
        fi
      done
      ;;
    -g|--github-release)
      GITHUB_RELEASE=true; shift
      ;;
    -w|--wait)
      WAIT="$2"; shift 2
      ;;
    -n|--dry-run)
      DRY_RUN=true; shift
      ;;
    -h|--help)
      sed -n '2,38p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    -*)
      die "Unknown option: $1"
      ;;
    *)
      TARGETS+=("$1"); shift
      ;;
  esac
done

if [[ -n "$SELECT" && ${#TARGETS[@]} -gt 0 ]]; then
  die "Name packages or pass --$SELECT, not both."
fi
if [[ "$SELECT" == "unpublished" ]]; then
  # Bumping would publish versions nobody chose; these are released as they are.
  if $BUMP_SET && [[ "$BUMP" != "none" ]]; then
    die "--unpublished publishes the versions in package.json; it can't be combined with --bump $BUMP."
  fi
  BUMP="none"
fi
[[ -z "$SELECT" && ${#TARGETS[@]} -eq 0 ]] && die "No packages specified. Run with --help for usage."
if $GITHUB_RELEASE; then
  command -v gh >/dev/null || die "--github-release needs the GitHub CLI (gh)."
fi

# ── Package metadata ──────────────────────────────────────────────────────────
pkg_field() { node -p "require('$1/package.json').$2" 2>/dev/null || true; }

# Whether name@version is already on npm. A failed lookup counts as not
# published, so the publish itself reports the real error.
is_published() {
  [[ "$(npm view "$1@$2" version 2>/dev/null || true)" == "$2" ]]
}

# Commit the version bump (if there was one), tag the release and create a
# GitHub release for it. Tags use the directory name, as the existing ones do
# (ui/v0.2.0). An existing tag is left alone; an existing release is skipped,
# so a run that failed after tagging can be finished by running it again.
github_release() {
  local pkg_dir="${1%/}" name="$2" ver="$3"
  local dir_name tag
  dir_name="$(basename "$pkg_dir")"
  tag="$dir_name/v$ver"
  if git -C "$SCRIPT_DIR" rev-parse -q --verify "refs/tags/$tag" >/dev/null; then
    warn "Tag $tag already exists; leaving it as it is"
  else
    if [[ "$BUMP" != "none" ]]; then
      git -C "$SCRIPT_DIR" add -- "$pkg_dir/package.json"
      git -C "$SCRIPT_DIR" commit -q -m "chore($dir_name): bump to $ver"
      success "Committed the bump to $ver"
    fi
    git -C "$SCRIPT_DIR" tag "$tag"
    git -C "$SCRIPT_DIR" push -q origin "refs/tags/$tag"
    success "Tagged and pushed $tag"
  fi
  if gh release view "$tag" >/dev/null 2>&1; then
    warn "GitHub release $tag already exists, skipping"
    return
  fi
  gh release create "$tag" --verify-tag --title "$name $ver" \
    --notes "Published to npm as \`$name@$ver\`."
  success "Created GitHub release $tag"
}

# ── Resolve package directories ───────────────────────────────────────────────
resolve_package() {
  local target="$1"
  # Strip leading @scope/ if present, try both directory name and package.json name
  for pkg_dir in "$PACKAGES_DIR"/*/; do
    [[ -f "$pkg_dir/package.json" ]] || continue
    local name dir_name
    name="$(pkg_field "$pkg_dir" name)"
    dir_name="$(basename "$pkg_dir")"
    if [[ "$name" == "$target" || "$dir_name" == "$target" || "$name" == "@ewanc26/$target" ]]; then
      echo "$pkg_dir"
      return
    fi
  done
  die "Could not find package matching: $target"
}

# Every package that isn't marked private.
public_packages() {
  for pkg_dir in "$PACKAGES_DIR"/*/; do
    [[ -f "$pkg_dir/package.json" ]] || continue
    [[ "$(pkg_field "$pkg_dir" private)" == "true" ]] && continue
    echo "$pkg_dir"
  done
}

# Print the given package directories (one per line on stdin) so that each
# comes after the workspace packages it depends on.
dependency_order() {
  node -e '
    const fs = require("fs");
    const path = require("path");
    const dirs = fs.readFileSync(0, "utf8").split("\n").filter(Boolean);
    const pkgs = dirs.map((dir) => ({ dir, json: require(path.join(dir, "package.json")) }));
    const byName = new Map(pkgs.map((p) => [p.json.name, p]));
    const done = new Set();
    const visiting = new Set();
    const out = [];
    const visit = (p) => {
      if (done.has(p.dir)) return;
      if (visiting.has(p.dir)) throw new Error(`Dependency cycle at ${p.json.name}`);
      visiting.add(p.dir);
      const deps = { ...p.json.dependencies, ...p.json.peerDependencies, ...p.json.devDependencies };
      for (const [name, range] of Object.entries(deps)) {
        const dep = byName.get(name);
        if (dep && String(range).startsWith("workspace:")) visit(dep);
      }
      visiting.delete(p.dir);
      done.add(p.dir);
      out.push(p.dir);
    };
    pkgs.forEach(visit);
    console.log(out.join("\n"));
  '
}

PKG_DIRS=()
if [[ -n "$SELECT" ]]; then
  while IFS= read -r dir; do PKG_DIRS+=("$dir"); done < <(public_packages)
else
  for target in "${TARGETS[@]}"; do PKG_DIRS+=("$(resolve_package "$target")"); done
fi

ORDERED=()
while IFS= read -r dir; do
  [[ -n "$dir" ]] && ORDERED+=("$dir")
done < <(printf '%s\n' "${PKG_DIRS[@]}" | awk '!seen[$0]++' | dependency_order)

if [[ "$SELECT" == "unpublished" ]]; then
  info "Checking npm for versions that aren't published yet..."
  PENDING=()
  for pkg_dir in "${ORDERED[@]}"; do
    is_published "$(pkg_field "$pkg_dir" name)" "$(pkg_field "$pkg_dir" version)" || PENDING+=("$pkg_dir")
  done
  ORDERED=("${PENDING[@]+"${PENDING[@]}"}")
  if [[ ${#ORDERED[@]} -eq 0 ]]; then
    success "Every public package's version is already on npm."
    exit 0
  fi
fi

echo ""
info "Publishing ${#ORDERED[@]} package(s), in this order:"
for pkg_dir in "${ORDERED[@]}"; do
  echo "      $(pkg_field "$pkg_dir" name)@$(pkg_field "$pkg_dir" version)"
done

if ! $DRY_RUN; then
  npm whoami >/dev/null 2>&1 || die "Not logged into npm. Run: npm login"
fi
if $GITHUB_RELEASE && ! $DRY_RUN; then
  gh auth status >/dev/null 2>&1 || die "Not logged into GitHub. Run: gh auth login"
  # Each tag must point at the code it published, so start from a clean tree.
  [[ -z "$(git -C "$SCRIPT_DIR" status --porcelain)" ]] || \
    die "--github-release needs a clean working tree. Commit or stash your changes first."
fi

# ── Main loop ─────────────────────────────────────────────────────────────────
RELEASED=()
SKIPPED=()

for pkg_dir in "${ORDERED[@]}"; do
  pkg_name="$(pkg_field "$pkg_dir" name)"
  current_ver="$(pkg_field "$pkg_dir" version)"

  echo ""
  info "Package:  ${bold}$pkg_name${reset} (${pkg_dir##"$SCRIPT_DIR/"})"
  info "Current:  $current_ver"
  info "Bump:     $BUMP"

  if [[ "$BUMP" == "none" ]]; then
    new_ver="$current_ver"
    if [[ "$SELECT" != "unpublished" ]] && is_published "$pkg_name" "$new_ver"; then
      warn "$pkg_name@$new_ver is already on npm, skipping"
      SKIPPED+=("$pkg_name@$new_ver")
      continue
    fi
  fi

  if $DRY_RUN; then
    [[ "$BUMP" != "none" ]] && dryrun "Would run: cd $pkg_dir && npm version $BUMP --no-git-tag-version"
    dryrun "Would run: pnpm --filter $pkg_name run --if-present build"
    dryrun "Would run: pnpm --filter $pkg_name publish --no-git-checks --access public"
    $GITHUB_RELEASE && dryrun "Would commit the bump (if any), tag $(basename "$pkg_dir")/v<version>, push the tag and create a GitHub release"
    RELEASED+=("$pkg_name@$current_ver")
    continue
  fi

  # Bump version
  if [[ "$BUMP" != "none" ]]; then
    new_ver="$(cd "$pkg_dir" && npm version "$BUMP" --no-git-tag-version | tr -d 'v')"
    success "Bumped to $new_ver"
  fi

  # Build
  info "Building..."
  pnpm --filter "$pkg_name" run --if-present build
  success "Built"

  # Publish
  info "Publishing..."
  pnpm --filter "$pkg_name" publish --no-git-checks --access public
  success "Published $pkg_name@$new_ver"

  RELEASED+=("$pkg_name@$new_ver")
  if $GITHUB_RELEASE; then
    github_release "$pkg_dir" "$pkg_name" "$new_ver"
  fi
done

# ── Downstream updates ────────────────────────────────────────────────────────
if [[ ${#DOWNSTREAM[@]} -gt 0 ]]; then
  if $DRY_RUN; then
    dryrun "Would wait ${WAIT}s for registry propagation"
    for dir in "${DOWNSTREAM[@]}"; do
      dryrun "Would run: cd $dir && pnpm install --registry https://registry.npmjs.org"
    done
  else
    echo ""
    for dir in "${DOWNSTREAM[@]}"; do
      abs_dir="$(cd "$SCRIPT_DIR" && cd "$dir" && pwd)"
      pkg_name_there="$(node -p "require('$abs_dir/package.json').name" 2>/dev/null || echo "$dir")"
      info "Updating downstream: ${bold}$pkg_name_there${reset}"

      # For each released package, update the constraint in package.json if pinned
      for released in "${RELEASED[@]+"${RELEASED[@]}"}"; do
        pkg="${released%@*}"   # e.g. @ewanc26/ui
        ver="${released##*@}"  # e.g. 0.3.4
        escaped_pkg="$(echo "$pkg" | sed 's/[\/&]/\\&/g')"
        sed -i '' "s/\"$escaped_pkg\": \"\^[0-9]*\.[0-9]*\.[0-9]*\"/\"$escaped_pkg\": \"^$ver\"/" \
          "$abs_dir/package.json" 2>/dev/null || true
      done

      # Retry install until the registry has propagated the new versions
      _attempt=0
      _max=10
      while true; do
        _attempt=$((_attempt + 1))
        info "Install attempt $_attempt/$_max..."
        if (cd "$abs_dir" && pnpm install --registry https://registry.npmjs.org 2>&1); then
          success "Updated $pkg_name_there"
          break
        fi
        if [[ $_attempt -ge $_max ]]; then
          die "Failed to install after $_max attempts. Registry may still be propagating — try again in a moment."
        fi
        warn "Not yet available, waiting ${WAIT}s..."
        sleep "$WAIT"
      done
    done
  fi
fi

# ── Summary ───────────────────────────────────────────────────────────────────
echo ""
if $DRY_RUN; then
  echo -e "${bold}Would release:${reset}"
else
  echo -e "${bold}Released:${reset}"
fi
for r in "${RELEASED[@]+"${RELEASED[@]}"}"; do
  echo -e "  ${green}✓${reset} $r"
done
if [[ ${#SKIPPED[@]} -gt 0 ]]; then
  echo -e "${bold}Already on npm:${reset}"
  for s in "${SKIPPED[@]}"; do
    echo -e "  ${yellow}-${reset} $s"
  done
fi
echo ""
