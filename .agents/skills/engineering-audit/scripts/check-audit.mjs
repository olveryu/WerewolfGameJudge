import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';
import {
  fail,
  missing,
  readChangeLedger,
  readLedger,
} from '../../deliver-change/scripts/ledger-table.mjs';

const changeChecker = fileURLToPath(
  new URL('../../deliver-change/scripts/check-ledger.mjs', import.meta.url),
);
const [file, mode, code, ...extra] = process.argv.slice(2);
if (!file || extra.length || !((!mode && !code) || (mode === '--advance' && code))) {
  fail('Usage: node check-audit.mjs AUDIT [--advance CODE]');
}

const table = readLedger(file);
const directions = table('Code,Direction,Status,Ledger,Checkpoint');
const carryovers = table('ID,From,To,Reason,Status');
if (!directions.size) fail('No directions');
const order = new Map([...directions.keys()].map((id, index) => [id, index]));

// Every rule on a single change ledger lives in the deliver-change checker; run it first,
// then read the ledger only for the cross-direction checks below.
const ledgers = new Map();
function changeLedger(id, args = []) {
  const ledger = resolve(dirname(file), directions.get(id).Ledger);
  const result = spawnSync(process.execPath, [changeChecker, ledger, ...args], {
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    fail(`${id}: change ledger ${ledger}: ${result.stderr.trim().replace(/^BLOCKED: /, '')}`);
  }
  const parsed = readChangeLedger(ledger);
  if (parsed.change.Audit !== id) fail(`${id}: change ledger belongs to ${parsed.change.Audit}`);
  ledgers.set(id, parsed);
  return parsed;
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
  changeLedger(id, ['--close']);
}
if (missing([...directions.values()].at(-1).Checkpoint)) fail('Schedule a final retrospective');

for (const [id, row] of carryovers) {
  if (!order.has(row.From) || !order.has(row.To)) fail(`${id}: unknown direction`);
  if (order.get(row.From) >= order.get(row.To)) {
    fail(`${id}: carryover must move to a later direction`);
  }
  if (missing(row.Reason)) fail(`${id}: missing reason`);
  if (row.Status === 'open') {
    if (directions.get(row.To).Status === 'done') fail(`${id}: unfinished in ${row.To}`);
  } else if (row.Status === 'resolved') {
    const target = directions.get(row.To);
    const destination =
      ledgers.get(row.To) ?? (missing(target.Ledger) ? null : changeLedger(row.To));
    const closed = destination?.items.get(id);
    if (!closed || !['resolved', 'retained'].includes(closed.Status)) {
      fail(`${id}: resolved before ${row.To} closed it`);
    }
  } else fail(`${id}: invalid carryover status`);
  if (ledgers.has(row.From) && ledgers.get(row.From).items.get(id)?.Status !== 'transferred') {
    fail(`${id}: ${row.From} does not mark it transferred`);
  }
}

// A transfer may pass through intermediate directions; every hop stays within From..To.
for (const [id, { items }] of ledgers) {
  for (const [item, row] of items) {
    if (row.Status !== 'transferred') continue;
    const carryover = carryovers.get(item);
    if (!carryover) fail(`${item}: ${id} transfers it without a carryover`);
    const position = order.get(id);
    if (position < order.get(carryover.From) || position >= order.get(carryover.To)) {
      fail(`${item}: ${id} is outside carryover ${carryover.From} to ${carryover.To}`);
    }
    const next = order.get(row.Proof);
    if (next === undefined || next <= position || next > order.get(carryover.To)) {
      fail(`${item}: transfer proof must name a later direction up to ${carryover.To}`);
    }
  }
}

if (mode === '--advance' && directions.get(code)?.Status !== 'done') {
  fail(`${code}: not delivered`);
}
process.stdout.write(
  `${mode ?? 'Structure'} OK: ${directions.size} directions, ${carryovers.size} carryovers\n`,
);
