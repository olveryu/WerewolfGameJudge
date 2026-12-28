---
name: engineering-audit
description: Start or resume a staged engineering and architecture audit with main-chat assessments, isolated implementation, review and a persistent handoff ledger. Use for 工程审核、继续工程审核、分方向架构评审. Not for a single bug investigation, ordinary PR review or a standalone code change.
---

# Engineering audit

## Core principles

- Do not use defensive programming to hide defects. Validate external inputs at the boundary and fail fast on broken internal invariants. Do not add speculative guards, redundant null checks, silent defaults or catch-and-continue paths. Handle expected failures in the owning layer and report actionable errors with diagnostic context through its logger and error pipeline.
- Verify the root cause against actual behavior and current engineering practice. Fix it in the responsible layer. Extract shared logic only when the underlying contract is shared; do not trade correctness for apparent simplicity.
- Review the full scope once, then follow the impact of each revision. Reuse valid evidence, never a previous sign-off. Apply [review scope](#review-scope) to self-review and independent review.
- Stop when the acceptance criteria and invariants hold and no evidenced blocker remains. Resolve blockers before delivery. Track nonblocking improvements, unrelated existing issues and extra test coverage separately. An imagined failure alone is not a reason to keep changing code.
- Judge engineering quality, not just defects. Start with what you would build from scratch to meet the requirements. Within the authorized scope, a full redesign or rewrite is as valid as retaining or improving the existing design.
- Justify retention and replacement with the same evidence: correctness, maintainability, operating cost, migration risk and rollback. Preserve required behavior and invariants, not the existing structure. Do not favor a smaller diff or defend work already invested, even in a refactor just completed.
- When several failures point to the same design flaw, reassess the architecture before patching another symptom. For example, if unrelated tasks repeatedly block each other, reconsider who owns each task's lifecycle before adding another timeout.

## Start or resume

1. Read the applicable project instructions and locate the project's existing Markdown ledger. Prefer the path supplied by the user or the current session's files; check for a matching `*-audit.md` and confirm the repository identity. If resuming and the ledger is missing or ambiguous, ask for its location. Never silently restart. For a new audit agree on scope and use the [ledger template](references/audit-ledger-template.md).
2. Read the current hold, last delivered revision, open work, and **all** incoming IDs for this direction. Reconcile the latest user instructions with the actual worktree, branch, PR, CI and active chat state. Resolve contradictions before advancing. A handoff, successful check or older permission cannot release a hold.
3. Confirm the mandate: read-only vs implementation, model and isolation requirements, budget, product boundaries, and separate permissions for commits, pushes, PRs and merges. The skill grants none. Respect existing authorization within its scope. Stop at any missing permission, unavailable required capability or explicit hold.
4. Work one direction at a time. Start a new delivery from the verified previous merge. To resume a milestone, verify the last agreed revision and any uncommitted changes before continuing in the same worktree. Recheck after compaction or handoff. Do not duplicate ongoing work.
5. For authorized side work use [coordination and handoffs](../parallel-orchestration/SKILL.md) within that direction only. A side assessment hands off evidence and limits, not acceptance. The main chat reads the current implementation, contracts, tests and relevant design itself.
6. Run the ledger checker as described in the [ledger template](references/audit-ledger-template.md). On first use, plan phase checkpoints after related directions and at campaign end. They are not additional directions.

For UI, [calibrate the review](../ui-design/SKILL.md#calibrate-the-review) against the current checkout before assessing or reusing evidence, including after a handoff. Calibration alone does not require the implementation workflow or new captures.

For assessment only, follow [read-only closure](#close-a-read-only-assessment) after the assessment below. Load the delivery checklist only for delivery.

## Assess before implementing

- Lead with overall and per-module quality using the [review template](references/review-template.md). Compare doing nothing with credible alternatives. Use current primary documentation for version-sensitive claims.
- Record each finding immediately with a stable ID, origin, evidence level, risk, proposed action and testable acceptance condition. Distinguish a verified defect from a design concern. Include cost, maintainability, failure visibility, recovery and testing even when tests pass.
- Define intended outcomes and non-goals before coding. Name the measurable behavior or design boundary that would justify the change and what would disprove the hypothesis. Do not inflate scope to improve a rating.
- Classify the actual change, not its size. Treat core architecture, concurrency, transactions, persistent data, migrations, rules and settlement as **high risk**. Escalate uncertainty. Record baseline → target → verification, preserved behavior, rollback feasibility and a stop condition. Reclassify if scope changes.
- Record the marginal cost and expected benefit of further work. Never defer a blocker to improve the score.
- Publish the **full initial assessment in a main-chat final response** before implementation. Never substitute progress commentary, a side chat, a link, or a table of contents. Verify the actual assessment content and record its location; a missing assessment must be published, not backdated. Publication does not authorize implementation. Check the user's mandate separately.

## Close a read-only assessment

Use this path only for assessment without implementation or a PR. While awaiting required review or release of a hold, keep the direction `active` and record the hold and next action in the ledger header. Do not add an implementation review row or run a closure check.

Include the verdict, evidence, limitations and follow-up owners in the main-chat assessment. Only after publication, release of any holds and completion of any scheduled [retrospective](#decisions-and-phase-retrospective), mark `assessed` and run `--close-assessment CODE`. This completes the assessment only. Keep unresolved IDs open or blocked, not retained just to advance. If remediation is later authorized, transfer the same IDs with history to an ordered implementation direction and apply all delivery gates.

## Implement and deliver

- Follow the approved workflow. If an isolated side chat is required, allow readiness only until the initial report is visible. Verify actual requested model settings when required using authorized metadata, not just a label. Give the same chat the baseline, IDs, acceptance criteria, stop conditions and reporting requirements. Do not allow further delegation unless authorized.
- Use a dedicated worktree for project changes. Reproduce risky hypotheses with real boundaries and controlled ordering when possible. Prefer the simplest design that fixes the root cause, preserve invariants, and surface actionable errors. Finish implementation before formal validation. Never weaken checks to pass.
- Keep milestones for one PR in one `active` delivery direction. In its history, link each milestone's evidence, review outcome and authorized commit, if any. A commit is not delivery or permission to start the next milestone. Check the agreed scope and holds before continuing.
- At PR creation publish a **complete main-chat update** with original findings, actual evidence, design decisions, delivery and gaps. Preserve the repository PR template and include the full assessment and outcomes in the PR itself. If material changes follow, update both. Report no-change findings without manufacturing a PR.
- Apply the [delivery checklist](references/delivery-checklist.md). Do not advance to the next direction until final main-chat delivery and ledger reconciliation. Report progress during long work, separately from formal reports.

## Review scope

Review every changed file and affected interaction on the first pass. For each subsequent revision:

1. Compare the last reviewed head to the candidate, including any base movement. Trace changes through callers, dependencies and shared contracts, even in unchanged files.
2. Verify the original counterexamples, regression risks and affected paths. Record which earlier evidence still applies and why. Repeat missing or invalidated checks and all required gates, not unrelated work.
3. Repeat a full review only when architecture, core invariants or the affected scope change materially, or when the impact cannot be bounded reliably. Record the trigger before expanding the review.

## High-risk review

Keep any required domain review at its own stage. A pre-PR review cannot satisfy the post-CI review below, even on the same commit. Reuse relevant findings, not sign-off.

After green CI and implementer self-review, the main chat arranges a distinct, authorized, non-author reviewer in a fresh read-only context. Give the exact base/head/tree, requirements, invariants and relevant project rules, not a desired verdict. Require the approved model if specified. No edits, publishing, delegation or merge by the reviewer. If unavailable, report the blocker; do not substitute self-review.

Require findings with location, reachable failure, impact and evidence, plus untested boundaries even if clean. The main chat adjudicates each finding on evidence. Return fixes to the implementer. Each new revision needs impact-based validation, green CI, self-review and fresh independent review under the scope above. Record both reviews against the same final head; a reviewer cannot authorize merging.

## Decisions and phase retrospective

Check [existing decisions and primitives](../../../docs/README.md#adr) before assessment. Record durable architectural decisions using the [ADR lifecycle](../../../docs/adr/template.md); link their IDs from the ledger. Supersede rather than erase. Do not create an ADR for every bug.

At each scheduled checkpoint, compare the combined changes with the phase baseline. Recheck earlier invariants and acceptance targets, look for duplicate abstractions, contradictory decisions and shifted costs, and reconcile every carried ID. Publish the main-chat verdict, evidence and next actions, then record the checkpoint before advancing. Reopen blockers; do not count this as another direction.

## Persistence

The ledger tracks audit progress; Git holds durable decisions. Memory, chat summaries and task tables are aids only. Enter new findings and deferrals when discovered. At every stage change record evidence, pending actions and holds. Reconcile incoming IDs at close. Keep personal details, credentials, session-specific authorizations and project-specific counters out of this reusable skill.

Example: “All tests pass; move on” is insufficient. “The transaction boundary is excellent because state and receipt commit together. A stale timer can still act after external I/O. Revalidate its business identity immediately before deciding; test a superseded timer and a harmless rename” is a reviewable decision.
