#!/bin/bash
set -Eeuo pipefail
cd "$(dirname "$0")/.."

fail() { echo "Release blocked: $*" >&2; exit 1; }
trap 'echo "Release failed at line $LINENO; inspect status, HEAD and remote refs before retrying. Do not bump twice." >&2' ERR

require_clean() {
  local changes
  changes=$(git status --porcelain --untracked-files=all --ignore-submodules=none)
  [[ -z "$changes" ]] || fail "Unexpected changes: $changes"
}

# Resolve Git's URL rewrites before checking cardinality. Never log transport URLs.
endpoint="release-$$"
destination=$(git remote get-url --all origin 2>/dev/null) || fail "Cannot resolve origin"
[[ -n "$destination" && "$destination" != *$'\n'* ]] || fail "Expected one origin destination"
destination_id=$(printf '%s' "$destination" | git hash-object --stdin)

# Pin transport independently of changes to origin, including changes during hooks.
transport() {
  RELEASE_URL="$destination" git --config-env="remote.$endpoint.url=RELEASE_URL" \
    --config-env="remote.$endpoint.pushurl=RELEASE_URL" "$@"
}

check_destination() {
  local fetch_urls push_urls pinned
  fetch_urls=$(git remote get-url --all origin 2>/dev/null) || fail "Cannot resolve fetch destination"
  push_urls=$(git remote get-url --push --all origin 2>/dev/null) || fail "Cannot resolve push destination"
  [[ "$fetch_urls" == "$destination" && "$push_urls" == "$destination" ]] ||
    fail "Expected one unchanged matching origin fetch and push destination"
  # 'remote get-url' only accepts configured remotes, not command-scoped aliases.
  if git config --get-regexp "^remote\\.$endpoint\\." >/dev/null 2>&1; then
    fail "Release remote name already in use"
  elif [[ $? != 1 ]]; then
    fail "Cannot inspect release remote configuration"
  fi
  pinned=$(transport ls-remote --get-url "$endpoint" 2>/dev/null) || fail "Cannot resolve pinned destination"
  [[ "$pinned" == "$destination" ]] || fail "Pinned destination was rewritten"
}

read_remote() {
  check_destination
  transport ls-remote --refs "$endpoint" "$@" 2>/dev/null || fail "Cannot read release refs at $destination_id"
}

check_tag() {
  local original peeled
  original=$(git rev-parse --verify "$ref")
  [[ "$original" == "$tag_object" ]] || fail "Local tag object changed: expected $tag_object"
  peeled=$(git rev-parse --verify "$tag_object^{commit}")
  [[ "$peeled" == "$commit" ]] || fail "Tag does not point to reviewed commit $commit"
}

publish() {
  local remote active head
  require_clean
  active=$(git symbolic-ref HEAD)
  head=$(git rev-parse HEAD)
  [[ "$active" == "$branch" && "$head" == "$commit" ]] || fail "Reviewed branch or commit changed"
  check_tag
  echo "Release identity: $destination_id $branch $commit $ref $tag_object"
  remote=$(read_remote "$branch" "$ref")
  if grep -Fq $'\t'"$ref" <<<"$remote"; then fail "Remote tag already exists: $tag"; fi
  if grep -Fxq "$commit"$'\t'"$branch" <<<"$remote"; then fail "Branch already published without tag; reconcile first"; fi
  check_destination
  check_tag
  if ! transport push --atomic --no-follow-tags "$endpoint" "$commit:$branch" "$tag_object:$ref" >/dev/null 2>&1; then
    echo "Push failed; local $tag and $commit retained. Do not bump twice. Remote refs:" >&2
    read_remote "$branch" "$ref" >&2
    exit 1
  fi
  remote=$(read_remote "$branch" "$ref")
  grep -Fxq "$commit"$'\t'"$branch" <<<"$remote" || fail "Remote mismatch: $branch expected $commit; got $remote"
  grep -Fxq "$tag_object"$'\t'"$ref" <<<"$remote" || fail "Remote mismatch: $ref expected $tag_object; got $remote"
  echo "Released $tag ($commit)"
}

check_destination
branch=$(git symbolic-ref HEAD)
base=$(git rev-parse HEAD)
require_clean
if [[ "${1-}" == --retry ]]; then
  [[ $# == 6 ]] || fail "Expected --retry DESTINATION_ID BRANCH_REF COMMIT TAG_REF TAG_OBJECT"
  [[ "$2" == "$destination_id" && "$3" == "$branch" && "$4" == "$base" ]] ||
    fail "Retry destination, branch or commit differs from original release"
  commit=$base
  tag=$(node -p "'v' + require('./package.json').version")
  ref="refs/tags/$tag"
  subject=$(git log -1 --format=%s)
  [[ "$5" == "$ref" && "$subject" == "release: $tag" ]] || fail "Not the original release"
  tag_object=$6
  check_tag
  remote_tag=$(read_remote "$ref")
  [[ -z "$remote_tag" ]] || fail "Remote tag already exists: $tag"
  CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false pnpm run test:all
  publish
  exit 0
fi

bump=${1-patch}
[[ $# -le 1 && "$bump" =~ ^(patch|minor|major)$ ]] || fail "Usage: bash scripts/release.sh [patch|minor|major]"
shallow=$(git rev-parse --is-shallow-repository)
[[ "$shallow" == false ]] || fail "Fetch full history first"
previous=$(git describe --tags --match 'v[0-9]*' --abbrev=0 HEAD)
current=$(node -p "require('./package.json').version")
[[ "$previous" == "v$current" ]] || fail "Previous tag $previous does not match v$current"

tag=$(node --input-type=module - "$current" "$bump" <<'NODE'
import { ANNOUNCEMENTS } from './packages/web/src/config/announcements.ts';
const [, , current, bump] = process.argv;
if (!/^\d+\.\d+\.\d+$/.test(current)) throw Error(`Unsupported version ${current}`);
const parts = current.split('.').map(Number);
const index = ['major', 'minor', 'patch'].indexOf(bump);
parts[index]++;
parts.fill(0, index + 1);
const tag = `v${parts.join('.')}`;
const entry = ANNOUNCEMENTS[tag];
if (!entry?.title?.trim() || !Array.isArray(entry.items) || !entry.items.length ||
    !entry.items.every(item => item.trim())) throw Error(`Missing or empty announcement: ${tag}`);
console.log(tag);
NODE
)
ref="refs/tags/$tag"
local_tag=$(git tag --list "$tag")
remote_tag=$(read_remote "$ref")
[[ -z "$local_tag$remote_tag" ]] || fail "Tag already exists: $tag"

pnpm version "$bump" --no-git-tag-version
git diff --quiet "$base" -- CHANGELOG.md || fail "Changelog changed during version bump"
node - "$previous" "$tag" "$base" <<'NODE'
const { execFileSync } = require('node:child_process');
const { readFileSync, writeFileSync } = require('node:fs');
const [, , previous, tag, base] = process.argv;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const before = JSON.parse(git('show', `${base}:package.json`));
require('node:assert/strict').deepEqual(require('./package.json'), { ...before, version: tag.slice(1) });
const log = git('log', '--format=- %s', `${previous}..${base}`).trimEnd();
const changes = log.split('\n').filter(line => !line.startsWith('- release:')).join('\n');
const text = readFileSync('CHANGELOG.md', 'utf8');
const start = text.search(/^## /m);
const heading = `## [${tag.slice(1)}]`;
if (!changes || start < 0 || text.includes(heading)) throw Error(`Invalid changelog or empty range for ${tag}`);
const date = new Date().toISOString().slice(0, 10);
writeFileSync('CHANGELOG.md', text.slice(0, start) + `${heading} - ${date}\n\n${changes}\n\n` + text.slice(start));
NODE

# Apply the same formatting as lint-staged before freezing the tested tree.
pnpm exec prettier --write package.json CHANGELOG.md
git add -- package.json CHANGELOG.md
paths=$(git diff --cached --name-only --no-renames "$base")
[[ "$paths" == $'CHANGELOG.md\npackage.json' ]] || fail "Unexpected release scope: $paths"
tree=$(git write-tree)

check_candidate() {
  local head revision_tree
  head=$(git rev-parse HEAD)
  revision_tree=$(git write-tree)
  [[ "$base" == "$head" && "$tree" == "$revision_tree" ]] || fail "Release candidate changed"
  git diff --quiet --ignore-submodules=none || fail "Unstaged changes in release candidate"
  local untracked
  untracked=$(git ls-files --others --exclude-standard)
  [[ -z "$untracked" ]] || fail "Untracked files: $untracked"
}

check_candidate
# Keep local development overrides out of the Worker's test bindings.
CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false pnpm run test:all
check_candidate
check_destination
git commit -m "release: $tag"
commit=$(git rev-parse HEAD)
actual=$(git show -s --format='%P %T' "$commit")
active=$(git symbolic-ref HEAD)
[[ "$actual" == "$base $tree" && "$branch" == "$active" ]] || fail "Commit differs from tested candidate"
require_clean
git tag "$tag" "$commit"
tag_object=$(git rev-parse --verify "$ref")
publish
