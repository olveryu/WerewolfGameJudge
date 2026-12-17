import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';
import { fail, missing, readLedger } from '../../deliver-change/scripts/ledger-table.mjs';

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
  const ledger = resolve(dirname(file), row.Ledger);
  const result = spawnSync(process.execPath, [changeChecker, ledger, '--close'], {
    encoding: 'utf8',
  });
  if (result.status !== 0) fail(`${id}: change ledger ${ledger}: ${result.stderr.trim()}`);
}
if (missing([...directions.values()].at(-1).Checkpoint)) fail('Schedule a final retrospective');

for (const [id, row] of carryovers) {
  if (
    !directions.has(row.From) ||
    !directions.has(row.To) ||
    row.From === row.To ||
    missing(row.Reason)
  ) {
    fail(`${id}: check from, to and reason`);
  }
  if (row.Status === 'open') {
    if (directions.get(row.To).Status === 'done') fail(`${id}: unfinished in ${row.To}`);
  } else if (row.Status !== 'resolved') fail(`${id}: invalid carryover status`);
}

if (mode === '--advance' && directions.get(code)?.Status !== 'done') {
  fail(`${code}: not delivered`);
}
process.stdout.write(
  `${mode ?? 'Structure'} OK: ${directions.size} directions, ${carryovers.size} carryovers\n`,
);
