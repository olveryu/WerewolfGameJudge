import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

import { decision, report, restore } from './lib/agent-candidates.mjs';
import { check, copilot, eventKey, project, recap } from './lib/agent-events.mjs';

const [action, ...args] = process.argv.slice(2);
const arity = {
  enable: 0,
  disable: 0,
  purge: 0,
  record: 1,
  copilot: 1,
  show: 1,
  report: 3,
  decide: 6,
  restore: 1,
};

function input() {
  const text = readFileSync(0, 'utf8');
  check(text.length <= 65536, 'Event too large');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON event');
  }
}

function taskId(value) {
  check(/^[a-f0-9]{32}$/.test(value), 'Expected random 32-hex task ID');
  return value;
}

/** Attach only to the owner's live task; return an explicit unsubscribe function. */
export function attachCopilot(session, worktree, task) {
  const script = fileURLToPath(import.meta.url);
  const recordEvent = (event) => {
    execFileSync(process.execPath, [script, 'record', taskId(task)], {
      cwd: worktree,
      input: JSON.stringify(copilot(event)),
      stdio: ['pipe', 'ignore', 'inherit'],
    });
  };
  const stop = ['assistant.usage', 'tool.execution_start', 'tool.execution_complete'].map((type) =>
    session.on(type, recordEvent),
  );
  return () => stop.forEach((unsubscribe) => unsubscribe());
}

function record(db, task, event) {
  const key = eventKey(event);
  const payload = JSON.stringify(event);
  const prior = db.prepare('SELECT payload FROM events WHERE task = ? AND key = ?').get(task, key);
  check(!prior || prior.payload === payload, 'Conflicting replay of event');
  if (!prior)
    db.prepare('INSERT INTO events VALUES (?, ?, ?, ?)').run(task, key, event.at, payload);
  const events = db.prepare('SELECT payload FROM events WHERE task = ? ORDER BY at, key').all(task);
  const facts = recap(events.map(({ payload }) => JSON.parse(payload)));
  check(facts.state !== 'conflict', 'Conflict with task boundaries');
  db.prepare('INSERT OR REPLACE INTO tasks VALUES (?, ?, ?)').run(
    task,
    facts.ended ?? null,
    JSON.stringify(facts),
  );
  return { state: facts.state, duplicate: Boolean(prior) };
}

function execute(db, event) {
  if (action === 'enable') {
    db.exec(`CREATE TABLE IF NOT EXISTS settings(enabled INTEGER);
      CREATE TABLE IF NOT EXISTS events(task TEXT, key TEXT, at INTEGER, payload TEXT, PRIMARY KEY(task,key));
      CREATE TABLE IF NOT EXISTS tasks(task TEXT PRIMARY KEY, ended INTEGER, facts TEXT);
      CREATE INDEX IF NOT EXISTS recent ON tasks(ended DESC, task);
      CREATE TABLE IF NOT EXISTS decisions(id TEXT PRIMARY KEY, fingerprint TEXT, status TEXT, since INTEGER, until INTEGER, quota INTEGER);
      DELETE FROM settings; INSERT INTO settings VALUES (1); PRAGMA user_version = 1`);
    return { enabled: true };
  }
  const enabled = db.prepare('SELECT enabled FROM settings').get()?.enabled === 1;
  switch (action) {
    case 'disable':
      db.exec('UPDATE settings SET enabled = 0');
      return { enabled: false };
    case 'purge':
      check(!enabled, 'Disable before purging');
      db.exec('DELETE FROM events; DELETE FROM tasks; DELETE FROM decisions');
      return { purged: true };
    case 'record':
    case 'copilot':
      check(enabled, 'Collection disabled');
      return record(db, taskId(args[0]), project(action === 'copilot' ? copilot(event) : event));
    case 'show': {
      const row = db.prepare('SELECT facts FROM tasks WHERE task = ?').get(taskId(args[0]));
      check(row, 'Task not found');
      return JSON.parse(row.facts);
    }
    case 'report': {
      const { completed, ...summary } = report(db, ...args.map(Number));
      return { ...summary, completed: completed.length };
    }
    case 'decide':
      decision(db, args[0], args[1], args[2], args.slice(3).map(Number));
      return { status: args[2] };
    case 'restore':
      return restore(db, args[0]);
    default:
      throw new Error('Unknown action');
  }
}

function main() {
  check(
    Object.hasOwn(arity, action) && args.length === arity[action],
    'Invalid command; see docs/agent-feedback.md',
  );
  process.umask(0o077);
  const gitDir = execFileSync('git', ['rev-parse', '--absolute-git-dir'], {
    encoding: 'utf8',
  }).trim();
  const directory = join(gitDir, 'agent-feedback');
  const file = join(directory, 'v1.sqlite');
  if (action === 'enable' && !existsSync(directory)) mkdirSync(directory, { mode: 0o700 });
  check(existsSync(directory), 'Collection not enabled in this worktree');
  const dir = lstatSync(directory);
  check(
    dir.isDirectory() && !(dir.mode & 0o077) && dir.uid === process.getuid(),
    'Unsafe feedback directory',
  );
  if (existsSync(file)) {
    const stat = lstatSync(file);
    check(
      stat.isFile() && !(stat.mode & 0o077) && stat.uid === process.getuid() && stat.nlink === 1,
      'Unsafe feedback database',
    );
  } else check(action === 'enable', 'Missing feedback database');
  const readOnly = ['show', 'report', 'restore'].includes(action);
  // Never wait for an input stream under the writer lock.
  const event = action === 'record' || action === 'copilot' ? input() : undefined;
  const db = new DatabaseSync(file, { readOnly, timeout: 5000 });
  try {
    db.exec(readOnly ? 'BEGIN' : 'PRAGMA secure_delete=ON; BEGIN IMMEDIATE');
    const version = db.prepare('PRAGMA user_version').get().user_version;
    check(version === 1 || (version === 0 && action === 'enable'), 'Unsupported feedback schema');
    const result = execute(db, event);
    db.exec('COMMIT');
    console.log(JSON.stringify({ version: 1, ...result }));
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(`Agent feedback: ${error.message}`);
    process.exitCode = 1;
  }
}
