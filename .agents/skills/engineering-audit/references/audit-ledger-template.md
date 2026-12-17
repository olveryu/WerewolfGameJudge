# Engineering audit ledger

Repository identity and scope:

Last verified baseline / current direction / explicit holds / next permitted action:

Project constraints, approval boundaries, required model and isolation:

## Ordered directions

| Code | Direction | Status | Ledger | Checkpoint |
| ---- | --------- | ------ | ------ | ---------- |

Use execution order. Status: `pending`, `active`, `done`. Ledger is the direction's change ledger, absolute or relative to this file; it is required once the direction is done. Set Checkpoint to `due` at planned phase ends (including the last row), then replace with the retrospective reference. Leave other checkpoints blank.

## Carryovers

| ID  | From | To  | Reason | Status |
| --- | ---- | --- | ------ | ------ |

One row per finding transferred between directions. From and To are direction codes; keep the history in Reason. Use `open` or `resolved`. Resolve only after the destination change ledger closes the item.

## Check the record

Copy the template outside the skill. Keep headers and outer pipes, one row per line, no pipes inside cells. The checker runs the `deliver-change` ledger checker, so both skills must be installed side by side. Run from this skill's `scripts` directory with Node.js, replacing AUDIT with the absolute ledger path and CODE with the direction:

```sh
node check-audit.mjs AUDIT
node check-audit.mjs AUDIT --advance CODE
```

The first command checks direction order, retrospectives and carryovers, and runs `--close` on the change ledger of every done direction. `--advance` additionally requires CODE to be done. Exit code 1 means blocked. Fix the missing evidence, never fill it with placeholders.

## Phase history

Append each retrospective: baseline versus combined result, regressions, contradictions, net maintenance cost, open IDs and next action. Link source reports. At campaign end list every still-open ID.
