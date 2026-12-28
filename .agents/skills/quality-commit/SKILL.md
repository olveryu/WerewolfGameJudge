---
name: quality-commit
description: 'Run scoped quality, lint or formatting checks. Commit only on a commit request and push only on a push request. Not for releases or a single targeted test.'
---

# Check and deliver a change

Communicate in Chinese. Treat checking, fixing, committing and pushing as separate permissions. A request to lint ends with lint; a request to commit does not authorize a push.

## 1. Define scope

Inspect `git status --short`, staged and unstaged diffs, untracked files and the [whole branch](../../../AGENTS.md#verify-and-report).
Distinguish files to check from files authorized for edits or staging. Preserve unrelated work. If scope is unclear or unrelated changes are already staged, stop before modifying the index.

## 2. Check

Use [root commands](../../../AGENTS.md#commands) and the [gate map](references/gate-map.md). On clean HEAD run `pnpm run preflight` with additional test paths for dependencies Vitest cannot trace, such as dynamic imports or files read at runtime. Include affected Worker, web or engine types and builds where root TypeScript does not reach.

When the branch changes the root ESLint config, use `pnpm run lint` instead of changed-file ESLint, including for removal or rename. Do not expand other checks.

For visible changes report [push readiness](../ui-design/SKILL.md#push-readiness) and follow the [screenshot gate](../../../e2e/AGENTS.md#screenshot-gate). Ordinary pushes do not require browser evidence or preview runs.
Follow [Visual Preview CI](../../../docs/game-ui-mock-design.md#visual-preview-ci) for branch selection and pending candidate imports before staging or advancing HEAD.

## 3. Resolve failures within scope

- Only auto-fix authorized lint and formatting issues: `pnpm exec eslint --no-warn-ignored --fix <files>` and `pnpm exec prettier --ignore-unknown --write <files>`. Inspect changes and repeat affected checks.
- Do not change business logic, tests or contracts to obtain a pass. Report failing tests. Limit separately authorized type fixes to a clear single-module cause without casts.
- Verify Knip findings against real consumers and configuration before any authorized removal. Rerun checks after fixes. Stop on unresolved failures.

## 4. Deliver only the requested steps

- **Commit:** follow [commit rules](references/commit-rules.md). Use the supplied message or derive it from the diff. Stage only agreed paths with `git add -- <paths>`. Inspect `git diff --cached` before committing. Respect the 100-character header limit and hooks.
- **Push:** confirm branch, remote and commits. Stop on failed or incomplete [required local checks](../../../AGENTS.md#verify-and-report). Keep `.husky/pre-push` enabled and verify the remote SHA and CI link. Releases retain the full local suite.
- **Report:** give scope, checks and results, fixes, commit hash if created, push status and blockers. Say explicitly which steps were not requested or not completed when relevant.

For [PR delivery](../../../docs/game-ui-mock-design.md#pr-交付) or requested CI follow-up, track the verified head and use [CI recovery](../ci-recovery/SKILL.md) for failures. A push alone does not authorize repairs.
