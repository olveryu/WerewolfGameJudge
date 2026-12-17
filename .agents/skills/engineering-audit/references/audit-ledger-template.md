# Engineering audit ledger

Repository identity and scope:

Last verified baseline / current direction / explicit holds / next permitted action:

Project constraints, approval boundaries, required model and isolation:

## Ordered directions

| Code | Direction | Status | Assessment | Delivery | Checkpoint |
| ---- | --------- | ------ | ---------- | -------- | ---------- |

Use execution order. Status: `pending`, `active`, `done`. Assessment links the main-chat verdict and trade-offs; Delivery links verified results and merge evidence or the no-change rationale. Set Checkpoint to `due` at planned phase ends (including the last row), then replace with the retrospective reference. Leave other checkpoints blank.

## Findings and carryovers

| ID  | Origin | Reason | Owner | Acceptance | Status | Proof |
| --- | ------ | ------ | ----- | ---------- | ------ | ----- |

One row per independently verifiable item. Preserve IDs and transfer history. Separate historical commitments from newly inferred checks. Record unavailable evidence as blocked. Close only with a verified outcome or a reasoned retention decision.

Use `open`, `blocked`, `resolved` or `retained`. Owner is the current direction code. On transfer keep the history in Reason, change Owner and keep the item open. Proof is mandatory for resolved or retained items.

## Current change

| Review | Risk | Assessment update | Validation | CI head | Self head | Independent head | Rollback | Hold |
| ------ | ---- | ----------------- | ---------- | ------- | --------- | ---------------- | -------- | ---- |

Before merge add a row with direction code, `high` or `standard`, main-chat update, test evidence, full commit hashes after successful checks and each review, recovery plan and `held` or `clear`. Clear only with authorization. Archive evidence in direction history. No review row needed for a no-change decision.

## Check the record

Copy the template outside the skill. Keep headers and outer pipes, one row per line, no pipes inside cells. Run from this skill's `scripts` directory with Node.js, replacing LEDGER with the absolute ledger path, CODE with the direction and HEAD with the live PR commit hash:

```sh
node check-ledger.mjs LEDGER
node check-ledger.mjs LEDGER --before-merge CODE HEAD
node check-ledger.mjs LEDGER --close CODE
```

The first command checks recorded structure and sequencing, not readiness. The other modes additionally check release or closure evidence. Exit code 1 means blocked. Fix the missing evidence, never fill it with placeholders. The checker cannot verify omitted history, judgment quality, a live PR, or reviewer independence.

## Direction history

Append overall and module verdicts, alternatives, changes or no-change reasoning, verification and limits, reviewed revision, CI, reviewer, merge evidence, unresolved risks and next action. Link source reports. On resume reconcile reported state with actual work. At campaign end list every still-open ID.
