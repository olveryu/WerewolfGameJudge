# Release boundaries and recovery

Use [the script](../../../../scripts/release.sh) only with approval to publish the reviewed branch and release tag. Verify origin, outgoing history, full history and the confirmed announcement first. The script requires a clean attached checkout, matching previous version tag, populated announcement and absent target tag locally and remotely.

The bump and generated changelog are the only staged files. The script runs `pnpm run test:all` against that candidate, checks tree identity through commit hooks, then atomically pushes only the tested commit to the branch and tag. Neither a successful push nor matching remote refs proves CI or deployment success.

On any error stop. Inspect `git status --short`, staged and working diffs, HEAD, local tag and `git ls-remote --refs origin refs/heads/<branch> refs/tags/<tag>`. Report the failed step and exact IDs.

- Before commit: preserve unrelated edits. With approval undo only verified script-generated edits before starting again from the original clean version.
- After commit: **never bump again**. Check parent, version, announcement, changelog, scope and tree against the candidate. If hooks changed content, stop for review; never tag an unverified commit.
- If both remote refs already match, report publication. For conflicts, partial publication or uncertain state, stop and reconcile; never force or delete tags. If publication is still pending, obtain retry approval, confirm a clean unchanged branch, rerun all gates including local `pnpm run test:all`, and verify or create the missing local tag at the reviewed SHA. Retry `git push --atomic --no-follow-tags origin <sha>:refs/heads/<branch> refs/tags/<tag>:refs/tags/<tag>` and independently verify both remote IDs (compare the tag object itself for signed tags). Never fall back to non-atomic publication or skip hooks.
