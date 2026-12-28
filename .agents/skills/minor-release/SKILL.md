---
name: minor-release
description: 'Prepare a minor release PR with a confirmed Chinese announcement and verify publication after merge. Not for patch, major, ordinary pushes or announcement-only requests.'
---

# Prepare a minor release PR

Communicate in Chinese. Confirm the minor bump and scope of authority. Follow [release boundaries and recovery](../../../docs/DEPLOYMENT.md#release-process). Copy, PR creation, merge and retry have separate approvals.

## Prepare

1. Verify clean full history, destination, current main, previous tag and absent target tag. Stop on uncertainty.
2. Read the root version and `git log --oneline <previous-tag>..HEAD`. Group player-visible features, fixes, performance and behavior changes. Ask about highlights, exclusions and ordering.
3. Increment the minor version and reset patch to zero. Show the exact Chinese `vX.Y.0` entry for `packages/web/src/config/announcements.ts` and wait for confirmation. Never edit `version.ts`.
4. Include the confirmed entry, root version and changelog in the same release PR. Keep all other changes out.

## Release

5. Run [scoped checks](../../../AGENTS.md#verify-and-report) and keep hooks enabled. Recheck history, clean status including untracked files, announcement and outgoing commits. Stop on a failed gate or uncertain scope.
6. With permission push `release/vX.Y.0` and open a PR to `main`. Report previous tag, copy, version, actual diff, head and full PR CI status. Wait for explicit merge approval.
7. After merge verify the main gate, tag SHA and GitHub Release independently. Stop on failure. With explicit recovery approval follow the [release procedure](../../../docs/DEPLOYMENT.md#release-process): retry the original job or resume its gated SHA from verified `main` after a publisher fix. Do not publish locally or equate a source release with deployment.
