# Change ledger

Repository identity and scope:

Last verified baseline / explicit holds / next permitted action:

Project constraints, approval boundaries, required model and isolation:

## Change

| Change | Audit | Status | Assessment | Delivery |
| ------ | ----- | ------ | ---------- | -------- |

One row. Change is a short stable name. Audit is the owning audit direction code, or `standalone` outside an audit. Status: `active`, `done`. Assessment links the main-chat verdict and trade-offs. Delivery links verified results and merge evidence; for a decision not to change anything write `no-change: <reason>` instead.

## Findings

| ID  | Origin | Reason | Acceptance | Status | Proof |
| --- | ------ | ------ | ---------- | ------ | ----- |

One row per independently verifiable item. Preserve IDs and transfer history. Separate historical commitments from newly inferred checks. Record unavailable evidence as blocked. Close only with a verified outcome or a reasoned retention decision.

Use `open`, `blocked`, `resolved`, `retained` or `transferred`. `transferred` moves an item to a later direction of the owning audit and is rejected for a standalone change; Proof names the destination direction code. Proof is mandatory for every closed item.

## Review

| Change | Risk | Assessment update | Validation | CI head | Self head | Independent head | Rollback | Hold |
| ------ | ---- | ----------------- | ---------- | ------- | --------- | ---------------- | -------- | ---- |

Before merge add one row with the change name, `high` or `standard`, main-chat update, test evidence, full commit hashes after successful checks and each review, recovery plan and `held` or `clear`. Clear only with authorization. A delivered change needs this row with all three hashes equal; a `no-change` delivery has none.

## Check the record

Copy the template outside the skill. Keep headers and outer pipes, one row per line, no pipes inside cells. Run from this skill's `scripts` directory with Node.js, replacing LEDGER with the absolute ledger path and HEAD with the live PR commit hash:

```sh
node check-ledger.mjs LEDGER
node check-ledger.mjs LEDGER --before-merge HEAD
node check-ledger.mjs LEDGER --close
```

The first command checks recorded structure, not readiness. The other modes additionally check release or closure evidence. Exit code 1 means blocked. Fix the missing evidence, never fill it with placeholders. The checker cannot verify omitted history, judgment quality, a live PR, or reviewer independence.

## History

Append verdicts, alternatives, changes or no-change reasoning, verification and limits, reviewed revision, CI, reviewer, merge evidence, unresolved risks and next action. Link source reports. On resume reconcile reported state with actual work.
