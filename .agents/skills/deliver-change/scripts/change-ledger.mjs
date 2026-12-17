import { FULL_HASH, fail, missing, readLedger, unverifiable } from './ledger-table.mjs';

const FINDING = ['open', 'blocked', 'resolved', 'retained', 'transferred'];
const NO_CHANGE = 'no-change:';
const REFERENCE = 'a link, commit hash, file:line or PR number';

export function readChangeLedger(file) {
  const table = readLedger(file);
  const changes = table('Change,Status,Assessment,Delivery');
  const items = table('ID,Origin,Reason,Acceptance,Status,Proof');
  const reviews = table(
    'Change,Risk,Assessment update,Validation,CI head,Self head,Independent head,Rollback,Hold',
  );
  if (changes.size !== 1) fail('Expected one change row');
  const [[name, change]] = changes;
  return { name, change, items, reviews };
}

/**
 * Checks one change ledger and returns it parsed. Whether a `transferred` finding reached a later
 * audit direction is an audit-level fact, so `--close` accepts transfers only when the
 * engineering-audit checker passes `transfersVerified` after checking its carryover rows.
 */
export function checkChangeLedger(file, { mode, head, transfersVerified = false } = {}) {
  const ledger = readChangeLedger(file);
  const { name, change, items, reviews } = ledger;
  if (!['active', 'done'].includes(change.Status)) fail(`${name}: invalid status`);
  const done = change.Status === 'done';
  if (done && missing(change.Assessment)) fail(`${name}: missing assessment`);
  const noChange = change.Delivery.startsWith(NO_CHANGE);
  if (noChange) {
    if (missing(change.Delivery.slice(NO_CHANGE.length).trim())) {
      fail(`${name}: no-change needs a reason`);
    }
  } else if (done && unverifiable(change.Delivery)) {
    fail(`${name}: delivery needs ${REFERENCE}`);
  }

  const open = [];
  for (const [id, row] of items) {
    if ([row.Origin, row.Reason, row.Acceptance].some(missing)) {
      fail(`${id}: check origin, reason and acceptance`);
    }
    if (!FINDING.includes(row.Status)) fail(`${id}: invalid finding status`);
    if (row.Status === 'open' || row.Status === 'blocked') {
      if (done) fail(`${id}: unfinished in ${name}`);
      open.push(id);
      continue;
    }
    if (missing(row.Proof)) fail(`${id}: missing closure evidence`);
    if (row.Status === 'resolved') {
      if (noChange) fail(`${id}: a no-change delivery cannot resolve a finding`);
      if (unverifiable(row.Proof)) fail(`${id}: resolved proof needs ${REFERENCE}`);
    }
    if (row.Status === 'transferred' && mode === '--close' && !transfersVerified) {
      fail(`${id}: transferred findings close only through the engineering-audit checker`);
    }
  }

  if (reviews.size > 1) fail('Expected at most one review row');
  const review = reviews.get(name);
  if (reviews.size && !review) fail(`Review must name change ${name}`);
  if (review) {
    if (!['high', 'standard'].includes(review.Risk) || !['held', 'clear'].includes(review.Hold)) {
      fail(`${name}: invalid review risk or hold`);
    }
    if (noChange) fail(`${name}: a no-change decision has no review record`);
  }
  if (done && !noChange) {
    if (!review) fail(`${name}: delivered change needs a review record`);
    checkReview(review['CI head']);
  }

  function checkReview(revision) {
    if (review.Hold !== 'clear' || !FULL_HASH.test(revision)) {
      fail(`${name}: missing release or CI revision`);
    }
    if (missing(change.Assessment)) fail(`${name}: missing assessment`);
    if (missing(review['Assessment update'])) fail(`${name}: missing assessment update`);
    if (missing(review.Rollback)) fail(`${name}: missing rollback`);
    if (unverifiable(review.Validation)) fail(`${name}: validation needs ${REFERENCE}`);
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
  return ledger;
}
