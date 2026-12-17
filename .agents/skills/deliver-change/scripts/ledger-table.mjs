import { readFileSync } from 'node:fs';
import process from 'node:process';

export const fail = (message) => {
  process.stderr.write(`BLOCKED: ${message}\n`);
  process.exit(1);
};

export const missing = (value) =>
  !value || /^(?:-|—|\?|？|TBD|TODO|pending|N\/?A|待填|待定|未定|暂无)$/i.test(value);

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
    if (error.code === 'ENOENT') fail(`Ledger not found: ${file}`);
    throw error;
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

export const CLOSED_FINDING = ['resolved', 'retained', 'transferred'];
export const NO_CHANGE = 'no-change:';

export function readChangeLedger(file) {
  const table = readLedger(file);
  const changes = table('Change,Audit,Status,Assessment,Delivery');
  const items = table('ID,Origin,Reason,Acceptance,Status,Proof');
  const reviews = table(
    'Change,Risk,Assessment update,Validation,CI head,Self head,Independent head,Rollback,Hold',
  );
  if (changes.size !== 1) fail('Expected one change row');
  const [[name, change]] = changes;
  return { name, change, items, reviews };
}
