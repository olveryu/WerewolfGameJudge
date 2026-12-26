---
name: minor-release
description: 'Prepare and publish a minor version release with a confirmed Chinese announcement. Not for a patch, major bump or announcement-only request.'
---

# Publish a minor release

Communicate in Chinese. Confirm the target branch, minor bump and publication authority. Read [release boundaries and recovery](references/release-script.md). Drafting copy never authorizes publication.

## Prepare

1. **Verify history first.** Follow the [shallow-clone guard](references/shallow-clone-guard.md). Stop if history or the previous release tag cannot be established.
2. **Summarize changes.** Read the root `package.json` version and `git log --oneline <previous-tag>..HEAD`. Group by commit type and retain only player-visible features, fixes, performance and behavior changes. Ask about highlights, exclusions and ordering.
3. **Confirm copy.** Compute the minor version with patch reset to zero. Draft a Chinese `'vX.Y.0'` entry at the top of `packages/web/src/config/announcements.ts`. Show it and wait for confirmation. Do not edit `version.ts` or pre-bump the version.
4. **Commit the announcement separately** if changed. Stage only that file, inspect the staged diff and use `docs(announcements): add vX.Y.0 What's New entry`.

## Release

5. Run scoped checks and the checks in `.husky/pre-push`. Recheck history, clean status including untracked files, announcement and outgoing commits. Stop on a failed gate or uncertain publication scope.
6. Run `bash scripts/release.sh minor` once. It runs local `pnpm run test:all` after preparing the version and changelog. No release exceptions. Keep hooks enabled.
7. Verify the release commit, changelog, tag target and remote branch/tag refs independently. On failure follow the recovery procedure above; do not bump again or retry without approval.
8. Report previous tag, new version, announcement, checks, actual file changes including lockfile status, commit, tag and remote result. Distinguish local completion from publication.
