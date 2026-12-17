import { readFileSync } from 'node:fs';
import process from 'node:process';

export class LedgerBlocked extends Error {}

export const fail = (message) => {
  throw new LedgerBlocked(message);
};

// A blocked record is reported in one line; any other error is a checker defect and keeps its stack.
export function runCheck(check) {
  try {
    process.stdout.write(`${check()}\n`);
  } catch (error) {
    if (!(error instanceof LedgerBlocked)) throw error;
    process.stderr.write(`BLOCKED: ${error.message}\n`);
    process.exitCode = 1;
  }
}

// Free text keeps the placeholders the original checker rejected; its quality is not machine-checkable.
export const missing = (value) => !value || /^(?:-|—|TBD|TODO|pending|待填)$/i.test(value);

// Evidence must be checkable: a link, a commit hash, a file:line reference or a PR number.
const REFERENCE = /https?:\/\/\S+|\b[0-9a-f]{7,40}\b|[\w./-]+\.\w+:\d+|(?:^|\s)#\d+\b/;
export const unverifiable = (value) => !REFERENCE.test(value);

export const FULL_HASH = /^[a-f0-9]{40}$/;

const cells = (line) =>
  line
    .trim()
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim());

function readLines(file) {
  try {
    return readFileSync(file, 'utf8').split(/\r?\n/);
  } catch (error) {
    return fail(`Cannot read ledger ${file}: ${error.code ?? error.message}`);
  }
}

export function readLedger(file) {
  const lines = readLines(file);
  return function table(columns) {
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
  };
}
