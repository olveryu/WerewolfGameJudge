---
name: minor-release
description: 'Prepare and publish a minor version release with a confirmed Chinese announcement. Not for a patch, major bump or announcement-only request.'
---

# Publish a minor release

Communicate in Chinese. Confirm the target branch and minor bump if ambiguous. The [release script](references/release-script.md) stages **all files**, commits, tags and pushes **all tags**. Do not run it for draft copy or with unrelated changes or tags awaiting publication.

## Prepare

1. **Verify history first.** Follow the [shallow-clone guard](references/shallow-clone-guard.md). Verify `git rev-parse --is-shallow-repository` and `git describe --tags --abbrev=0 HEAD`. Stop if history or the previous release tag cannot be established.
2. **Summarize changes.** Read the root `package.json` version and `git log --oneline <previous-tag>..HEAD`. Group by commit type and retain only player-visible features, fixes, performance and behavior changes. Ask about highlights, exclusions and ordering.
3. **Confirm copy.** Compute the minor version with patch reset to zero. Draft a Chinese `'vX.Y.0'` entry at the top of `packages/web/src/config/announcements.ts`. Show it and wait for confirmation. Do not edit `version.ts` or pre-bump the version.
4. **Commit the announcement separately** if changed. Stage only that file, inspect the staged diff and use `docs(announcements): add vX.Y.0 What's New entry`.

## Release

5. Run scoped checks and the checks in `.husky/pre-push`. Recheck history, clean status including untracked files, announcement key and outgoing tags. Stop on a failed gate or uncertain publication scope.
6. Run `bash scripts/release.sh minor` once. Decline unexpected dirty-tree prompts and inspect the listed changes. The announcement check runs **after** the version bump; on interruption inspect status, version, commit and tag before retrying.
7. Verify the release commit, changelog, tag target and remote branch/tag refs independently. A failed push can leave a local tag even if the script exits successfully. Do not bump again. Report the pending refs and confirm any retry before publishing.
8. Report previous tag, new version, announcement, checks, actual file changes including lockfile status, commit, tag and remote result. Distinguish local completion from publication.
