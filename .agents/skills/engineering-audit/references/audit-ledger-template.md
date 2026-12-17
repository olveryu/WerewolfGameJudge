# Engineering audit ledger

Repository identity and scope:

Last verified baseline / current direction / explicit holds / next permitted action:

Project constraints, approval boundaries, required model and isolation:

## Ordered directions

| Code | Direction | Status | Ledger | Checkpoint |
| ---- | --------- | ------ | ------ | ---------- |

Use execution order. Status: `pending`, `active`, `done`. Ledger is the direction's change ledger, absolute or relative to this file, linked from one direction only; it is required once the direction is done. Set Checkpoint to `due` at planned phase ends (including the last row), then replace with the retrospective reference. Leave other checkpoints blank.

## Carryovers

| ID  | From | To  | Reason | Status |
| --- | ---- | --- | ------ | ------ |

One row per finding transferred between directions, with an ID unique across the audit. From is the original direction and To the current destination, later in the order. Only the From ledger holds the item as `transferred`, with Proof exactly To; only the To ledger closes it. A further move updates To and the From proof and keeps the history in Reason. Use `open` or `resolved`. Resolve only after the destination change ledger closes the item as `resolved` or `retained`.

## Check the record

Copy the template outside the skill. Keep headers and outer pipes, one row per line, no pipes inside cells. The checker runs the `deliver-change` ledger checker, so both skills must be installed side by side. Run from this skill's `scripts` directory with Node.js, replacing AUDIT with the absolute ledger path and CODE with the direction:

```sh
node check-audit.mjs AUDIT
node check-audit.mjs AUDIT --advance CODE
```

The first command checks direction order, retrospectives and carryovers, and closes the change ledger of every done direction with the `deliver-change` rules, accepting transfers only after tying each to its carryover row. It checks the destination ledger before a carryover is resolved. `--advance` additionally requires CODE to be done. Exit code 1 means blocked, reported in one line. Fix the missing evidence, never fill it with placeholders. The checker cannot verify omitted history, judgment quality, a live PR, or reviewer independence.

## Phase history

Append each retrospective: baseline versus combined result, regressions, contradictions, net maintenance cost, open IDs and next action. Link source reports. At campaign end list every still-open ID.
