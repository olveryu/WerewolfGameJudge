---
name: deliver-change
description: 'Take one engineering change in this repository from proposal to verified delivery. Use when about to propose or deliver a code change: feature, fix, refactor, migration, new game, role or preset. Diagnosis alone belongs to debug-issue, multi-direction audits to engineering-audit, checks and commits to quality-commit.'
---

# Deliver a change

Judge engineering quality first. Finding defects is one part of the job. A sound decision to retain a design can be the entire deliverable.

## When to open

Open the ledger when an implementation is about to be proposed, and keep it until delivery is reconciled. Domain skills keep their own steps; this skill owns the assessment, ledger, review and delivery around them.

- Defect: run `debug-issue` steps 1–2 without a ledger. Open it at step 3; the cause and fix proposal are the initial assessment. Diagnosis-only work never opens one.
- New game, role or preset: open it at the domain skill's first step; the design, role or deal proposal is the initial assessment.
- Any other feature, refactor or migration: open it before the first proposal.
- Never: read-only questions, `query-prod-data`, a standalone `independent-review` or `review-werewolf-addition`, `minor-release`.

## Start or resume

1. Read the applicable project instructions and locate the change ledger. Prefer the path supplied by the user or the current session's files and confirm the repository identity. If resuming and the ledger is missing or ambiguous, ask for its location. Never silently restart. For a new change use the [ledger template](references/change-ledger-template.md).
2. Read the current hold, last delivered revision, open work, and **all** incoming IDs. Check live branch, PR, CI and active chat state. Resolve contradictions before advancing. Do not duplicate an active implementation or restart a paused one.
3. Confirm the mandate: read-only vs implementation, model and isolation requirements, budget, product boundaries, and separate permissions for commits, pushes, PRs and merges. The skill grants none. Respect existing authorization within its scope. Stop at any missing permission, unavailable required capability or explicit hold.
4. The main chat reads the current implementation, contracts, tests and relevant design itself. Start from the verified previous merge, not a stale checkout. Recheck this after compaction or a handoff.
5. Run the ledger checker as described in the [ledger template](references/change-ledger-template.md).

## Assess before implementing

- Use the [assessment template](references/assessment-template.md). Lead with overall and per-module quality. Explain what is excellent, what is merely functional, what to improve and what to replace. Compare against doing nothing and a credible alternative, including what you would build today. Use current primary documentation for version-sensitive claims.
- Record each finding immediately with a stable ID, origin, evidence level, risk, proposed action and testable acceptance condition. Distinguish a verified defect from a design concern. Include cost, maintainability, failure visibility, recovery and testing even when tests pass.
- Define intended outcomes and non-goals before coding. Name the measurable behavior or design boundary that would justify the change and what would disprove the hypothesis. Do not inflate scope to improve a rating.
- Classify the actual change, not its size. Treat core architecture, concurrency, transactions, persistent data, migrations, rules and settlement as **high risk**. Escalate uncertainty. Record baseline → target → verification, preserved behavior, rollback feasibility and a stop condition. Reclassify if scope changes.
- Stop refactoring when acceptance criteria and invariants hold, responsibilities are clear, and no unresolved in-scope risk or evidenced benefit justifies more change. Record the marginal cost versus benefit. Track unrelated discoveries separately; never defer a blocker to improve the score.
- Publish the **full initial assessment in a main-chat final response** before handing off implementation. Never substitute progress commentary, a side chat, a link, or a table of contents. Verify the actual assessment content and record its location; a missing assessment must be published, not backdated. Implement only after the assessment is approved.

## Implement and deliver

- Follow the approved workflow. If an isolated side chat is required, allow readiness only until the initial report is visible. Verify actual requested model settings when required using authorized metadata, not just a label. Give the same chat the baseline, IDs, acceptance criteria, stop conditions and reporting requirements. Do not allow further delegation unless authorized.
- Use a dedicated worktree for project changes. Reproduce risky hypotheses with real boundaries and controlled ordering when possible. Prefer the simplest design that fixes the root cause, preserve invariants, and surface actionable errors. Finish implementation before formal validation. Never weaken checks to pass.
- Validate, commit and push through `quality-commit`, one requested step at a time.
- At PR creation publish a **complete main-chat update** with original findings, actual evidence, design decisions, delivery and gaps. Preserve the repository PR template and include the full assessment and outcomes in the PR itself. If material changes follow, update both. Record a decision not to change anything as a `no-change` delivery without manufacturing a PR.
- Apply the [delivery checklist](references/delivery-checklist.md). Close the ledger only after final main-chat delivery and ledger reconciliation. Report progress during long work, separately from formal reports.

## Review

**REQUIRED SUB-SKILL:** After green CI and implementer self-review, obtain review of the same final head through `independent-review`. Every change needs it; a `no-change` delivery does not. For high risk the assessment also covers reproduction with real boundaries, rollback and data recovery, mixed-version impact and failure signals, and the reviewer checks those claims.

The main chat adjudicates each finding on evidence and agrees any disposition other than a fix with the user. Return fixes to the implementer. A changed revision invalidates prior sign-off and requires fresh validation, CI, self-review and independent review. Record both reviews against the same final head; a reviewer cannot authorize merging.

## Decisions

Record durable architectural decisions in the project's existing decision log or inline in the ledger: ID, context, options including retention, decision, trade-offs, evidence and reopening trigger. Supersede rather than erase. Do not create an ADR for every bug.

## Persistence

The ledger is the record of project decisions; memory, chat summaries and task tables are aids only. Enter new findings and deferrals when discovered. At every stage change record evidence, pending actions and holds. Reconcile incoming IDs at close. Keep personal details, credentials, session-specific authorizations and project-specific counters out of this reusable skill.

Example: “All tests pass; move on” is insufficient. “The transaction boundary is excellent because state and receipt commit together. A stale timer can still act after external I/O. Revalidate its business identity immediately before deciding; test a superseded timer and a harmless rename” is a reviewable decision.
