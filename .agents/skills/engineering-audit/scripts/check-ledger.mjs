import { readFileSync } from 'node:fs';
import process from 'node:process';

const [file, mode, code, head, ...extra] = process.argv.slice(2);
const fail = (message) => {
  process.stderr.write(`BLOCKED: ${message}\n`);
  process.exit(1);
};
if (
  !file ||
  extra.length ||
  !(
    (!mode && !code && !head) ||
    (['--close', '--close-assessment'].includes(mode) && code && !head) ||
    (mode === '--before-merge' && code && head && /^[a-f0-9]{40}$/.test(head))
  )
) {
  fail(
    'Usage: node check-ledger.mjs LEDGER [--close CODE | --close-assessment CODE | --before-merge CODE HEAD]',
  );
}

const lines = readFileSync(file, 'utf8').split(/\r?\n/);
const cells = (line) =>
  line
    .trim()
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim());
const missing = (value) => !value || /^(?:-|—|TBD|TODO|pending|待填)$/i.test(value);

function table(columns) {
  const headers = columns.split(',');
  const starts = lines.flatMap((line, i) =>
    line.trim().startsWith('|') && cells(line).join(',') === columns ? [i] : [],
  );
  if (starts.length !== 1) fail(`Expected one table: ${columns}`);
  const first = starts[0] + 1;
  const separator = cells(lines[first] ?? '');
  if (separator.length !== headers.length || !separator.every((s) => /^:?-+:?$/.test(s))) {
    fail(`Invalid table separator on line ${first + 1}`);
  }
  const rows = new Map();
  for (let i = first + 1; i < lines.length; i++) {
    if (!lines[i].trim()) {
      if (lines[i + 1]?.trim().startsWith('|')) fail(`Unexpected table break on line ${i + 1}`);
      break;
    }
    const values = cells(lines[i]);
    if (!/^\|.*\|$/.test(lines[i].trim()) || values.length !== headers.length) {
      fail(`Malformed row on line ${i + 1}`);
    }
    const key = values[0];
    if (missing(key) || rows.has(key)) fail(`Missing or duplicate ${headers[0]}: ${key}`);
    rows.set(key, Object.fromEntries(headers.map((h, j) => [h, values[j]])));
  }
  return rows;
}

const directions = table('Code,Direction,Status,Assessment,Delivery,Checkpoint');
const items = table('ID,Origin,Reason,Owner,Acceptance,Status,Proof');
const reviews = table(
  'Review,Risk,Assessment update,Validation,CI head,Self head,Independent head,Rollback,Hold',
);
if (!directions.size) fail('No directions');
let unfinished = false;
for (const [id, row] of directions) {
  if (missing(row.Direction) || !['pending', 'active', 'assessed', 'done'].includes(row.Status)) {
    fail(`${id}: invalid direction or status`);
  }
  if (unfinished && row.Status !== 'pending') fail(`${id}: previous direction unfinished`);
  unfinished = !['done', 'assessed'].includes(row.Status);
  if (row.Status === 'assessed' && reviews.has(id))
    fail(`${id}: read-only direction has implementation review`);
  if (
    !unfinished &&
    (missing(row.Assessment) || missing(row.Delivery) || row.Checkpoint === 'due')
  ) {
    fail(`${id}: missing assessment, delivery or retrospective`);
  }
}
if (missing([...directions.values()].at(-1).Checkpoint)) fail('Schedule a final retrospective');

const open = [];
const tracked = [];
for (const [id, row] of items) {
  if (!directions.has(row.Owner) || [row.Origin, row.Reason, row.Acceptance].some(missing)) {
    fail(`${id}: check owner, origin, reason and acceptance`);
  }
  const owner = directions.get(row.Owner);
  if (owner.Status === 'assessed' && row.Status === 'resolved') {
    fail(`${id}: read-only assessment cannot resolve findings`);
  }
  if (['resolved', 'retained'].includes(row.Status)) {
    if (missing(row.Proof)) fail(`${id}: missing closure evidence`);
  } else if (['open', 'blocked'].includes(row.Status)) {
    if (owner.Status === 'done') fail(`${id}: unfinished in ${row.Owner}`);
    if (owner.Status === 'assessed') {
      const followUp = /^owner: ([^;]+); evidence: (.+)$/.exec(row.Proof);
      if (!followUp || followUp.slice(1).some((value) => missing(value.trim()))) {
        fail(`${id}: missing follow-up owner or evidence`);
      }
      tracked.push(`${id} (${row.Status}, ${row.Proof})`);
    }
    if (row.Owner === code) open.push(id);
  } else fail(`${id}: invalid finding status`);
}
for (const [id, row] of reviews) {
  if (
    !directions.has(id) ||
    !['high', 'standard'].includes(row.Risk) ||
    !['held', 'clear'].includes(row.Hold)
  ) {
    fail(`${id}: invalid review direction, risk or hold`);
  }
  if (directions.get(id).Status === 'done') checkReview(id, row, row['CI head']);
}

function checkReview(id, review, revision) {
  if (review.Hold !== 'clear' || !/^[a-f0-9]{40}$/.test(revision)) {
    fail(`${id}: missing release or CI revision`);
  }
  if (
    [
      directions.get(id).Assessment,
      review['Assessment update'],
      review.Validation,
      review.Rollback,
    ].some(missing)
  ) {
    fail(`${id}: missing assessment, update, validation or rollback`);
  }
  const checks = ['CI head', 'Self head'];
  if (review.Risk === 'high') checks.push('Independent head');
  for (const field of checks) {
    if (review[field] !== revision) fail(`${id}: missing or stale ${field}`);
  }
}

if (mode === '--before-merge') {
  if (directions.get(code)?.Status !== 'active' || !reviews.has(code)) {
    fail(`${code}: require active direction and review record`);
  }
  checkReview(code, reviews.get(code), head);
  if (open.length) fail(`${code}: open items ${open.join(', ')}`);
}
if (mode === '--close' && directions.get(code)?.Status !== 'done') fail(`${code}: not delivered`);
if (mode === '--close-assessment' && directions.get(code)?.Status !== 'assessed') {
  fail(`${code}: not assessed`);
}
if (tracked.length) process.stdout.write(`Unresolved: ${tracked.join(', ')}\n`);
process.stdout.write(
  `${mode ?? 'Structure'} OK: ${directions.size} directions, ${items.size} items\n`,
);
