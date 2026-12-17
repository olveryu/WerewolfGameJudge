import { dirname, resolve } from 'node:path';
import { checkChangeLedger } from '../../deliver-change/scripts/change-ledger.mjs';
import {
  LedgerBlocked,
  fail,
  missing,
  readLedger,
} from '../../deliver-change/scripts/ledger-table.mjs';

/** Checks an audit ledger and the change ledger of every done direction; returns a summary. */
export function checkAudit(file, { mode, code } = {}) {
  const table = readLedger(file);
  const directions = table('Code,Direction,Status,Ledger,Checkpoint');
  const carryovers = table('ID,From,To,Reason,Status');
  if (!directions.size) fail('No directions');
  const order = new Map([...directions.keys()].map((id, index) => [id, index]));

  const owners = new Map();
  for (const [id, row] of directions) {
    if (missing(row.Ledger)) continue;
    const path = resolve(dirname(file), row.Ledger);
    if (owners.has(path)) fail(`${id}: change ledger ${path} also belongs to ${owners.get(path)}`);
    owners.set(path, id);
  }

  // Every single-ledger rule lives in deliver-change; this checker adds the cross-direction rules.
  const ledgers = new Map();
  function changeLedger(id, mode) {
    const path = resolve(dirname(file), directions.get(id).Ledger);
    try {
      ledgers.set(id, checkChangeLedger(path, { mode, transfersVerified: true }));
    } catch (error) {
      if (error instanceof LedgerBlocked) fail(`${id}: change ledger ${path}: ${error.message}`);
      throw error;
    }
    return ledgers.get(id);
  }

  let unfinished = false;
  for (const [id, row] of directions) {
    if (missing(row.Direction) || !['pending', 'active', 'done'].includes(row.Status)) {
      fail(`${id}: invalid direction or status`);
    }
    if (unfinished && row.Status !== 'pending') fail(`${id}: previous direction unfinished`);
    unfinished = row.Status !== 'done';
    if (unfinished) continue;
    if (row.Checkpoint === 'due') fail(`${id}: missing retrospective`);
    if (missing(row.Ledger)) fail(`${id}: missing change ledger`);
    changeLedger(id, '--close');
  }
  if (missing([...directions.values()].at(-1).Checkpoint)) fail('Schedule a final retrospective');

  // A carryover row is the single owner record: From marks the finding transferred to the current
  // To, and only To may close it. Intermediate directions never hold it.
  for (const [id, row] of carryovers) {
    if (!order.has(row.From) || !order.has(row.To)) fail(`${id}: unknown direction`);
    if (order.get(row.From) >= order.get(row.To)) {
      fail(`${id}: carryover must move to a later direction`);
    }
    if (missing(row.Reason)) fail(`${id}: missing reason`);
    if (!['open', 'resolved'].includes(row.Status)) fail(`${id}: invalid carryover status`);
    const source = ledgers.get(row.From)?.items.get(id);
    if (ledgers.has(row.From) && source?.Status !== 'transferred') {
      fail(`${id}: ${row.From} does not mark it transferred`);
    }
    if (source && source.Proof !== row.To) fail(`${id}: transfer proof must name ${row.To}`);
    if (row.Status === 'open') {
      if (directions.get(row.To).Status === 'done') fail(`${id}: unfinished in ${row.To}`);
      continue;
    }
    const destination =
      ledgers.get(row.To) ?? (missing(directions.get(row.To).Ledger) ? null : changeLedger(row.To));
    if (!['resolved', 'retained'].includes(destination?.items.get(id)?.Status)) {
      fail(`${id}: resolved before ${row.To} closed it`);
    }
  }

  for (const [id, { items }] of ledgers) {
    for (const [item, row] of items) {
      const carryover = carryovers.get(item);
      if (row.Status === 'transferred' && !carryover) {
        fail(`${item}: ${id} transfers it without a carryover`);
      }
      if (carryover && id !== carryover.From && id !== carryover.To) {
        fail(`${item}: ${id} holds it outside carryover ${carryover.From} to ${carryover.To}`);
      }
    }
  }

  if (mode === '--advance' && directions.get(code)?.Status !== 'done') {
    fail(`${code}: not delivered`);
  }
  return `${mode ?? 'Structure'} OK: ${directions.size} directions, ${carryovers.size} carryovers`;
}
