---
name: engineering-audit
description: Start or resume a staged engineering and architecture audit with main-chat assessments, isolated implementation, review and a persistent handoff ledger. Use for 工程审核、继续工程审核、分方向架构评审. Not for a single bug investigation, ordinary PR review or a standalone code change.
---

# Engineering audit

## Core principles

- Judge engineering quality, not just defects. Start with what you would build from scratch to meet the requirements. Within the authorized scope, a full redesign or rewrite is as valid as retaining or improving the existing design.
- Justify retention and replacement with the same evidence: correctness, maintainability, operating cost, migration risk and rollback. Preserve required behavior and invariants, not the existing structure. Do not favor a smaller diff or defend work already invested, even in a refactor just completed.
- When several failures point to the same design flaw, reassess the architecture before patching another symptom. For example, if unrelated tasks repeatedly block each other, reconsider who owns each task's lifecycle before adding another timeout.

## Start or resume

1. Read the applicable project instructions and locate the project's existing Markdown ledger. Prefer the path supplied by the user or the current session's files; check for a matching `*-audit.md` and confirm the repository identity. If resuming and the ledger is missing or ambiguous, ask for its location. Never silently restart. For a new audit agree on scope and use the [ledger template](references/audit-ledger-template.md).
2. Read the current hold, last delivered revision, open work, and **all** incoming IDs for this direction. Check live branch, PR, CI and active chat state. Resolve contradictions before advancing. Do not duplicate an active implementation or restart a paused one.
3. Confirm the mandate: read-only vs implementation, model and isolation requirements, budget, product boundaries, and separate permissions for commits, pushes, PRs and merges. The skill grants none. Respect existing authorization within its scope. Stop at any missing permission, unavailable required capability or explicit hold.
4. Work one direction at a time. The main chat reads the current implementation, contracts, tests and relevant design itself. Start from the verified previous merge, not a stale checkout. Recheck this after compaction or a handoff.
5. Run the ledger checker as described in the [ledger template](references/audit-ledger-template.md). On first use, plan phase checkpoints after related directions and at campaign end. They are not additional directions.

## Assess before implementing

- Use the [review template](references/review-template.md). Lead with overall and per-module quality. Explain what is excellent, what is merely functional, what to improve and what to replace. Compare against doing nothing and a credible alternative, including what you would build today. Use current primary documentation for version-sensitive claims.
- Record each finding immediately with a stable ID, origin, evidence level, risk, proposed action and testable acceptance condition. Distinguish a verified defect from a design concern. Include cost, maintainability, failure visibility, recovery and testing even when tests pass.
- Define intended outcomes and non-goals before coding. Name the measurable behavior or design boundary that would justify the change and what would disprove the hypothesis. Do not inflate scope to improve a rating.
- Classify the actual change, not its size. Treat core architecture, concurrency, transactions, persistent data, migrations, rules and settlement as **high risk**. Escalate uncertainty. Record baseline → target → verification, preserved behavior, rollback feasibility and a stop condition. Reclassify if scope changes.
- Stop refactoring when acceptance criteria and invariants hold, responsibilities are clear, and no unresolved in-scope risk or evidenced benefit justifies more change. Record the marginal cost versus benefit. Track unrelated discoveries separately; never defer a blocker to improve the score.
- Publish the **full initial assessment in a main-chat final response** before handing off implementation. Never substitute progress commentary, a side chat, a link, or a table of contents. Verify the actual assessment content and record its location; a missing assessment must be published, not backdated.

## Implement and deliver

- Follow the approved workflow. If an isolated side chat is required, allow readiness only until the initial report is visible. Verify actual requested model settings when required using authorized metadata, not just a label. Give the same chat the baseline, IDs, acceptance criteria, stop conditions and reporting requirements. Do not allow further delegation unless authorized.
- Use a dedicated worktree for project changes. Reproduce risky hypotheses with real boundaries and controlled ordering when possible. Prefer the simplest design that fixes the root cause, preserve invariants, and surface actionable errors. Finish implementation before formal validation. Never weaken checks to pass.
- At PR creation publish a **complete main-chat update** with original findings, actual evidence, design decisions, delivery and gaps. Preserve the repository PR template and include the full assessment and outcomes in the PR itself. If material changes follow, update both. Report no-change findings without manufacturing a PR.
- Apply the [delivery checklist](references/delivery-checklist.md). Do not advance to the next direction until final main-chat delivery and ledger reconciliation. Report progress during long work, separately from formal reports.

## High-risk review

After green CI and implementer self-review, the main chat arranges a distinct, authorized, non-author reviewer in a fresh read-only context. Give the exact base/head/tree, requirements, invariants and relevant project rules, not a desired verdict. Require the approved model if specified. No edits, publishing, delegation or merge by the reviewer. If unavailable, report the blocker; do not substitute self-review.

Require findings with location, reachable failure, impact and evidence, plus untested boundaries even if clean. The main chat adjudicates each finding on evidence. Return fixes to the implementer. A changed revision requires fresh validation, CI, self-review and independent review. Record both reviews against the same final head; a reviewer cannot authorize merging.

## Decisions and phase retrospective

Record durable architectural decisions in the project's existing decision log or inline in the ledger: ID, context, options including retention, decision, trade-offs, evidence and reopening trigger. Supersede rather than erase. Do not create an ADR for every bug.

At each scheduled checkpoint, compare the combined changes with the phase baseline. Recheck earlier invariants and acceptance targets, look for duplicate abstractions, contradictory decisions and shifted costs, and reconcile every carried ID. Publish the main-chat verdict, evidence and next actions, then record the checkpoint before advancing. Reopen blockers; do not count this as another direction.

## Persistence

The ledger is the record of project decisions; memory, chat summaries and task tables are aids only. Enter new findings and deferrals when discovered. At every stage change record evidence, pending actions and holds. Reconcile incoming IDs at close. Keep personal details, credentials, session-specific authorizations and project-specific counters out of this reusable skill.

Example: “All tests pass; move on” is insufficient. “The transaction boundary is excellent because state and receipt commit together. A stale timer can still act after external I/O. Revalidate its business identity immediately before deciding; test a superseded timer and a harmless rename” is a reviewable decision.
