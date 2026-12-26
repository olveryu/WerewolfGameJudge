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

Follow [visual preflight](../../../e2e/AGENTS.md#visual-preflight); reuse only matching scope including Playground groups. Do not substitute a local sample for the full CI catalogue.

Use [root commands](../../../AGENTS.md#commands) and the [gate map](references/gate-map.md). For delivery run targeted tests, affected typechecks/builds and changed-file checks. Include Worker, web or engine checks where root TypeScript does not reach.

After implementation and nonvisual checks run the [impact preflight](../../../e2e/AGENTS.md#visual-preflight) automatically, including for test-only changes. Inspect differences; reuse matching evidence. For visible changes apply [push readiness](../ui-design/SKILL.md#push-readiness) and the [screenshot gate](../../../e2e/AGENTS.md#screenshot-gate). Include approved baselines and before/after evidence in the same PR.

## 3. Resolve failures within scope

- Only auto-fix authorized lint and formatting issues: `pnpm exec eslint --no-warn-ignored --fix <files>` and `pnpm exec prettier --ignore-unknown --write <files>`. Inspect changes and repeat affected checks.
- Do not change business logic, tests or contracts to obtain a pass. Report failing tests. Limit separately authorized type fixes to a clear single-module cause without casts.
- Verify Knip findings against real consumers and configuration before any authorized removal. Rerun checks after fixes. Stop on unresolved failures.

## 4. Deliver only the requested steps

- **Commit:** follow [commit rules](references/commit-rules.md). Use the supplied message or derive it from the diff. Stage only agreed paths with `git add -- <paths>`. Inspect `git diff --cached` before committing. Respect the 100-character header limit and hooks.
- **Push:** confirm branch, remote and commits. Apply the [final local test requirement](../../../AGENTS.md#verify-and-report) before invoking Git. Stop on failed or incomplete `pnpm run test:all`. Keep `.husky/pre-push` enabled and verify the remote result.
- **Report:** give scope, checks and results, fixes, commit hash if created, push status and blockers. Say explicitly which steps were not requested or not completed when relevant.

If remote CI follow-up was also requested, continue with [CI recovery](../ci-recovery/SKILL.md) on the verified head. A push alone does not authorize repairs.
