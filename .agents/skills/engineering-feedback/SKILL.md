---
name: engineering-feedback
description: 'Manual local engineering feedback only: 复盘最近 7 天的工程记录 for a read-only report, or 实施 OPT-001 for one explicitly authorized candidate. Not a scheduled review, general audit or PR request.'
---

# Engineering feedback

Use [local commands and evidence limits](../../../docs/agent-feedback.md) in the opted-in clone. Linked worktrees share one store. Never enable collection, finish pending sessions, inspect session logs, upload evidence or call another model for this workflow. Report pending hook observations separately; never infer outcomes or rank them as completed tasks. Stop on missing data, unknown intent, stale evidence or command errors. Keep session IDs, task IDs and raw facts private.

## Report only

Check [current primitives and decisions](../../../docs/README.md#primitives) for existing remedies and counterevidence. Signals are not causes. Maintain affected cards and [lasting decisions](../../../docs/adr/template.md) only in authorized implementation.

1. Require a user-specified period and bounded quota (default 30 tasks, maximum 100). For “复盘最近 7 天的工程记录” freeze `until = Date.now()` once and `from = until - 7 * 86400000`. Run `node scripts/agent-feedback.mjs report <from> <until> 30`. Keep the exact window, quota and fingerprints for local follow-up.
2. Inspect relevant tasks with `show` only as needed. Check the current base, relevant fixes, tests, existing decisions and earlier resolved candidates. Distinguish expected gates, cancellations and unavailable data from real failures. Compare successes without the signal; retries, parallel jobs and recurring symptoms are not independent causes.
3. Report coverage, truncation, ranked IDs, counts, decision status, counterevidence, uncertainty, expected benefit, cost, a falsifiable hypothesis and a cheap verification. Recommend nothing if evidence is thin, contradictory, already addressed or not actionable. A rejected/deferred/resolved item needs new evidence before reconsideration.
4. Stop. No decision writes, implementation, scheduling or PR. Never silently expand the window.

## Implement one

1. Require an explicit implementation request naming one candidate, e.g. “实施 OPT-001”. A report, stored approval or broad improvement request is insufficient. Recover that report's exact window, quota and fingerprint. If unavailable, request the reference or use `restore` for an already approved record. Never guess the latest window.
2. For fresh approval record only the selected ID with `decide`, then `restore <id>`. If evidence changed, stop and request renewed selection. Reproduce on current main, inspect intervening fixes and counterexamples. Stop if resolved, duplicated, out of scope or unmeasurable.
3. Follow [engineering audit](../engineering-audit/SKILL.md) for assessment, risk, ledger and review. Define baseline, control workload, target, rollback and stop condition before edits. Use a dedicated implementation worktree; do not copy the database. Apply the owning area rules and the smallest justified change.
4. Repeat the same workload and negative cases after implementation; compare outcomes and costs, disclose missing usage and regressions. Run [quality checks](../quality-commit/SKILL.md). Report remaining gaps, then compare the same metric in a later user-requested window; no scheduled follow-up. Record a decision only when authorized.
5. Commit, push, PR creation, status changes and merge each require separate permission. Only on explicit PR request follow [Ready delivery](../../../docs/game-ui-mock-design.md#pr-交付), CI, self-review and required independent review. Never publish evidence, auto-merge or deploy.
