---
name: ci-recovery
description: Diagnose remote CI failures and coordinate authorized repairs through verification on the current PR head, including 修复 CI、推送后跟进检查 and visual CI failures. Not for local pre-commit checks alone or deployment.
---

# Recover a failing CI run

Report in Chinese. Confirm the repository, PR, target branch, current head SHA and requested
stopping point first. Diagnosis does not authorize edits. A repair request does not grant
permission to publish, accept baselines, merge or deploy. Keep explicit holds in force.

## 1. Collect one view of the failures

Use `gh pr view` to identify the head and checks, then `gh run view` for the matching runs,
attempts and jobs. Distinguish the PR head from a synthetic merge revision. Record run links,
job conclusions and missing evidence. Check for an active owner before starting work.

Read the [PR gate](../../../.github/workflows/ci-pr.yml) and
[test dependencies](../../../.github/workflows/ci-tests.yml). Trace aggregate failures to
the first failing steps. A skipped dependent job is not a second defect or a passing test.
Drafts deliberately fail `ci-gate`. Check non-browser jobs and unit artifacts for real failures. Converting to draft replaces the entire run for that PR. Do not rerun deferred checks or change PR status without permission. Verify the new ready run even if the SHA is unchanged.
Inspect available failures while unrelated jobs run. For E2E follow the
[failure evidence order](../../../e2e/AGENTS.md#investigate-a-failure).
For UI failures, [calibrate the review](../ui-design/SKILL.md#calibrate-the-review)
before classifying differences.

## 2. Group by cause, not job name

For each suspected cause record the failing input, first divergence, affected checks,
evidence, owner and verification needed. Separate confirmed regressions, intentional
changes, flaky behavior, infrastructure failures and unknowns. Do not infer a flake from
a passing retry alone. If evidence is missing, report the gap rather than editing by guess.

- A single type error breaking compilation and blocking functional shards needs one fix.
- A broken asset request affecting functional and visual tests needs one investigation.
- A lint failure and unrelated screenshot drift can be investigated independently.
  Do not wait for lint to pass before diagnosing the visual job.

## 3. Assign only independent work

Handle small fixes and shared causal chains directly. For substantial independent groups
use [parallel coordination](../parallel-orchestration/SKILL.md) when permitted. Do not start
a fixed number of chats or one per shard. Give each group its revision, evidence, write
boundaries and stop conditions. If causes converge, transfer ownership before further edits.
One coordinator integrates changes and handles authorized publication.

## 4. Verify each cause and the combined result

Follow [defect diagnosis](../debug-issue/SKILL.md) for reported bugs and
[functional spec rules](../new-e2e-spec/SKILL.md) for Playwright journey changes,
not screenshot-only work.
Fix the owning layer within the authorized scope. Never weaken assertions, thresholds,
required checks or retry policy to obtain a pass.

Visual approval is independent of task assignment. Follow the
[Web approval stages](../../../packages/web/AGENTS.md#visual-approval) and
[screenshot gate](../../../e2e/AGENTS.md#screenshot-gate) even when one person owns all fixes.
Distinguish build, render, incomplete candidate and comparison failures. A failed render
needs shard evidence, not a baseline update. For authorized comparisons, inspect expected,
actual and diff against [design intent](../ui-design/SKILL.md#verify-the-result).
Follow [Visual Preview CI](../../../docs/game-ui-mock-design.md#visual-preview-ci) for same-head
manual candidates and exact imports. Accept verified in-scope differences without asking twice.
Escalate uncertain or out-of-scope changes; use [defect diagnosis](../debug-issue/SKILL.md)
for regressions. A red comparison alone never justifies replacing baselines.

After implementation, verify each original counterexample and affected consumers, then
check the integrated change. A worker report or local pass is not a remote CI result.
Keep failures, unrun checks and approval holds distinct.

## 5. Deliver once and verify the current head

Use [quality and delivery](../quality-commit/SKILL.md) for authorized local checks,
commits and pushes. Batch compatible repairs; avoid competing pushes. If the head changes,
reconcile the delta, invalidate affected evidence and refresh the run list. Never reuse
an earlier green gate or stale visual candidate as sign-off.

Report the verified SHA, causes, repairs, local evidence, run links, required conclusions
and remaining decisions. A queued, cancelled or missing required check is not success.
Stop at the requested boundary or when further work requires new evidence or permission.
