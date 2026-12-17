---
name: engineering-audit
description: 'Plan and run a staged, multi-direction engineering and architecture audit of this repository with phase retrospectives. Use for 工程审核、继续工程审核、分方向架构评审. A single change belongs to deliver-change, a single revision review to independent-review.'
---

# Engineering audit

Coordinate a campaign of directions. The engineering judgment of each direction happens in `deliver-change`.

## Start or resume

1. Locate the project's existing audit ledger. Prefer the path supplied by the user or the current session's files; check for a matching `*-audit.md` and confirm the repository identity. If resuming and the ledger is missing or ambiguous, ask for its location. Never silently restart. For a new audit agree on scope and use the [audit ledger template](references/audit-ledger-template.md).
2. Read the current hold, current direction and open carryovers, then resume the active direction's change ledger through `deliver-change`, which owns live-state checks and the mandate.
3. Work one direction at a time, in ledger order.
4. On first use, plan phase checkpoints after related directions and at campaign end. They are not additional directions. Run the audit checker as described in the [audit ledger template](references/audit-ledger-template.md).

## Each direction

**REQUIRED SUB-SKILL:** Use `deliver-change` for the direction's assessment, change ledger, implementation, review and delivery. Set the change ledger's Audit to the direction code and record its path in the direction row. Enter every incoming carryover ID in that ledger as a finding. A no-change decision is recorded there as a `no-change` delivery and needs no PR.

## Carryovers

A finding that moves to a later direction is marked `transferred` in its change ledger, with the destination direction as proof, and gets a carryover row in the audit ledger. A further move keeps the row, updates To and records the history in Reason. Never mark a transferred item resolved. Resolve the carryover only after the destination change ledger closes the item; the checker enforces this.

## Phase retrospective

At each scheduled checkpoint, compare the combined changes with the phase baseline. Recheck earlier invariants and acceptance targets, look for duplicate abstractions, contradictory decisions and shifted costs, and reconcile every carried ID. Publish the main-chat verdict with baseline versus combined result, regressions, contradictions, net maintenance cost, open IDs and next actions, then record the checkpoint before advancing. Reopen blockers; do not count this as another direction.

## Advance

Run the audit checker with `--advance CODE` before starting the next direction. If blocked, keep the verified merge fact but do not start the next direction. At campaign end list every still-open ID.

## Persistence

The audit ledger records direction order, carryovers and retrospectives; each change ledger records its own evidence. Memory, chat summaries and task tables are aids only. At every stage change record pending actions and holds. Keep personal details, credentials, session-specific authorizations and project-specific counters out of this reusable skill.
