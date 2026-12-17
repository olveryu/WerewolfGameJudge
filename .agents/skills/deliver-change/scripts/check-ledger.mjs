import process from 'node:process';
import { CLOSED_FINDING, NO_CHANGE, fail, missing, readChangeLedger } from './ledger-table.mjs';

const [file, mode, head, ...extra] = process.argv.slice(2);
if (
  !file ||
  extra.length ||
  !(
    (!mode && !head) ||
    (mode === '--close' && !head) ||
    (mode === '--before-merge' && head && /^[a-f0-9]{40}$/.test(head))
  )
) {
  fail('Usage: node check-ledger.mjs LEDGER [--close | --before-merge HEAD]');
}

const { name, change, items, reviews } = readChangeLedger(file);
if (missing(change.Audit)) fail(`${name}: missing audit direction or standalone`);
if (!['active', 'done'].includes(change.Status)) fail(`${name}: invalid status`);
const done = change.Status === 'done';
if (done && (missing(change.Assessment) || missing(change.Delivery))) {
  fail(`${name}: missing assessment or delivery`);
}
const noChange = change.Delivery.startsWith(NO_CHANGE);
if (noChange && missing(change.Delivery.slice(NO_CHANGE.length).trim())) {
  fail(`${name}: no-change needs a reason`);
}

const open = [];
for (const [id, row] of items) {
  if ([row.Origin, row.Reason, row.Acceptance].some(missing)) {
    fail(`${id}: check origin, reason and acceptance`);
  }
  if (CLOSED_FINDING.includes(row.Status)) {
    if (missing(row.Proof)) fail(`${id}: missing closure evidence`);
    if (row.Status === 'transferred' && change.Audit === 'standalone') {
      fail(`${id}: transferred outside an audit direction`);
    }
  } else if (['open', 'blocked'].includes(row.Status)) {
    if (done) fail(`${id}: unfinished in ${name}`);
    open.push(id);
  } else fail(`${id}: invalid finding status`);
}
if (reviews.size > 1) fail('Expected at most one review row');
const review = reviews.get(name);
if (reviews.size && !review) fail(`Review must name change ${name}`);
if (
  review &&
  (!['high', 'standard'].includes(review.Risk) || !['held', 'clear'].includes(review.Hold))
) {
  fail(`${name}: invalid review risk or hold`);
}
if (noChange && review) fail(`${name}: a no-change decision has no review record`);
if (done && !noChange) {
  if (!review) fail(`${name}: delivered change needs a review record`);
  checkReview(review['CI head']);
}

function checkReview(revision) {
  if (review.Hold !== 'clear' || !/^[a-f0-9]{40}$/.test(revision)) {
    fail(`${name}: missing release or CI revision`);
  }
  if (
    [change.Assessment, review['Assessment update'], review.Validation, review.Rollback].some(
      missing,
    )
  ) {
    fail(`${name}: missing assessment, update, validation or rollback`);
  }
  for (const field of ['CI head', 'Self head', 'Independent head']) {
    if (review[field] !== revision) fail(`${name}: missing or stale ${field}`);
  }
}

if (mode === '--before-merge') {
  if (done || !review) fail(`${name}: require active change and review record`);
  checkReview(head);
  if (open.length) fail(`${name}: open items ${open.join(', ')}`);
}
if (mode === '--close' && !done) fail(`${name}: not delivered`);
process.stdout.write(`${mode ?? 'Structure'} OK: ${name}, ${items.size} items\n`);
