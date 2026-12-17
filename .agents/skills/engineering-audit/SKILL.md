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

**REQUIRED SUB-SKILL:** Use `deliver-change` for the direction's assessment, change ledger, implementation, review and delivery. Record the change ledger's path in the direction row; one ledger belongs to one direction. Enter every carryover ID whose To is this direction in that ledger, unchanged, as a finding. A no-change decision is recorded there as a `no-change` delivery and needs no PR.

## Carryovers

A finding that moves to a later direction is marked `transferred` in its change ledger, with the destination direction code as proof, and gets a carryover row in the audit ledger. The row is the item's single owner record: only From marks it transferred and only To closes it. A further move updates To and the From ledger's proof and records the history in Reason; intermediate directions never hold the item. Carryover IDs are unique across the audit. Never mark a transferred item resolved. Resolve the carryover only after the destination change ledger closes the item. A change ledger with transfers closes only through the audit checker.

## Phase retrospective

At each scheduled checkpoint, compare the combined changes with the phase baseline. Recheck earlier invariants and acceptance targets, look for duplicate abstractions, contradictory decisions and shifted costs, and reconcile every carried ID. Publish the main-chat verdict with baseline versus combined result, regressions, contradictions, net maintenance cost, open IDs and next actions, then record the checkpoint before advancing. Reopen blockers; do not count this as another direction.

## Advance

Run the audit checker with `--advance CODE` before starting the next direction. If blocked, keep the verified merge fact but do not start the next direction. At campaign end list every still-open ID.

## Persistence

The audit ledger records direction order, carryovers and retrospectives; each change ledger records its own evidence as `deliver-change` defines. Record the audit's pending actions and holds whenever a direction or checkpoint changes.
