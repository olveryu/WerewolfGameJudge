import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

import { decision, report, restore } from './lib/agent-candidates.mjs';
import { check, copilot, digest, eventKey, project, recap } from './lib/agent-events.mjs';

const [action, ...args] = process.argv.slice(2);
const arity = {
  enable: 0,
  'enable-hooks': 0,
  hook: 1,
  finish: 2,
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
  check(text.length <= (action === 'hook' ? 10 * 1024 * 1024 : 65536), 'Event too large');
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

function git(...args) {
  return execFileSync('git', ['rev-parse', ...args], { encoding: 'utf8' }).trim();
}

function observe(db, { sessionId, timestamp, cwd, toolResult }) {
  const [kind] = args;
  check(
    ['sessionStart', 'postToolUse', 'postToolUseFailure', 'agentStop'].includes(kind),
    'Unknown hook',
  );
  check(
    typeof sessionId === 'string' && sessionId.length > 0 && sessionId.length <= 256,
    'Invalid session',
  );
  check(Number.isSafeInteger(timestamp) && timestamp > 0, 'Invalid hook timestamp');
  check(
    typeof cwd === 'string' &&
      isAbsolute(cwd) &&
      existsSync(cwd) &&
      realpathSync(cwd) === realpathSync(git('--show-toplevel')),
    'Hook outside worktree',
  );
  if (kind === 'postToolUse') check(toolResult?.resultType === 'success', 'Unexpected tool result');
  db.prepare('INSERT INTO observations(session, at, kind, sha) VALUES (?, ?, ?, ?)').run(
    digest(sessionId).slice(0, 32),
    timestamp,
    kind,
    git('HEAD'),
  );
  return {};
}

function pending(db, from, until, limit) {
  return db
    .prepare(
      `SELECT session, min(at) AS firstAt, max(at) AS lastAt,
    sum(kind='sessionStart') AS starts, sum(kind='agentStop') AS turns,
    sum(kind='postToolUse') AS successes, sum(kind='postToolUseFailure') AS failures
    FROM observations WHERE task IS NULL GROUP BY session
    HAVING lastAt >= ? AND lastAt < ? ORDER BY lastAt DESC, session LIMIT ?`,
    )
    .all(from, until, limit);
}

// Seal only the observed segment. Later turns in this chat belong to a new segment.
function finish(db) {
  const [session, outcome] = args;
  check(['success', 'failure', 'cancel'].includes(outcome), 'Expected success, failure or cancel');
  const rows = db
    .prepare(
      `SELECT rowid, at, kind, sha FROM observations
    WHERE session = ? AND task IS NULL ORDER BY at, rowid`,
    )
    .all(taskId(session));
  check(rows.length > 0, 'No pending observations');
  const task = randomBytes(16).toString('hex');
  const first = rows[0];
  const at = Date.now();
  check(at > rows.at(-1).at, 'Check observation timestamps before finishing');
  record(db, task, project({ kind: 'start', at: first.at, sha: first.sha }));
  const insert = db.prepare('INSERT INTO events VALUES (?, ?, ?, ?)');
  for (const row of rows) {
    if (row.kind !== 'postToolUse' && row.kind !== 'postToolUseFailure') continue;
    // No reliable call ID: unmatched ends preserve failure evidence without inventing durations.
    const event = project({
      kind: 'end',
      at: row.at,
      id: String(row.rowid),
      failed: row.kind === 'postToolUseFailure',
    });
    insert.run(task, eventKey(event), event.at, JSON.stringify(event));
  }
  const result = record(db, task, project({ kind: outcome, at, sha: rows.at(-1).sha }));
  db.prepare('UPDATE observations SET task = ? WHERE session = ? AND task IS NULL').run(
    task,
    session,
  );
  return { task, state: result.state };
}

function execute(db, event) {
  if (action === 'enable' || action === 'enable-hooks') {
    db.exec(`CREATE TABLE IF NOT EXISTS settings(enabled INTEGER);
      CREATE TABLE IF NOT EXISTS events(task TEXT, key TEXT, at INTEGER, payload TEXT, PRIMARY KEY(task,key));
      CREATE TABLE IF NOT EXISTS tasks(task TEXT PRIMARY KEY, ended INTEGER, facts TEXT);
      CREATE INDEX IF NOT EXISTS recent ON tasks(ended DESC, task);
      CREATE TABLE IF NOT EXISTS decisions(id TEXT PRIMARY KEY, fingerprint TEXT, status TEXT, since INTEGER, until INTEGER, quota INTEGER);
      CREATE TABLE IF NOT EXISTS observations(session TEXT, at INTEGER, kind TEXT, sha TEXT, task TEXT);
      CREATE INDEX IF NOT EXISTS pending_session ON observations(session, at) WHERE task IS NULL;
      DELETE FROM settings; PRAGMA user_version = 1`);
    db.prepare('INSERT INTO settings VALUES (?)').run(action === 'enable-hooks' ? 2 : 1);
    return { enabled: true, hooks: action === 'enable-hooks' };
  }
  const mode = db.prepare('SELECT enabled FROM settings').get()?.enabled;
  check([0, 1, 2].includes(mode), 'Invalid feedback settings');
  const enabled = mode !== 0;
  switch (action) {
    case 'hook':
      return mode === 2 ? observe(db, event) : {};
    case 'finish':
      check(mode === 2, 'Hooks not enabled');
      return finish(db);
    case 'disable':
      db.exec('UPDATE settings SET enabled = 0');
      return { enabled: false };
    case 'purge':
      check(!enabled, 'Disable before purging');
      db.exec(
        'DELETE FROM events; DELETE FROM tasks; DELETE FROM decisions; DELETE FROM observations',
      );
      return { purged: true };
    case 'record':
    case 'copilot':
      check(enabled, 'Collection disabled');
      return record(db, taskId(args[0]), project(action === 'copilot' ? copilot(event) : event));
    case 'show': {
      const row = db.prepare('SELECT facts FROM tasks WHERE task = ?').get(taskId(args[0]));
      check(row, 'Task not found');
      const facts = JSON.parse(row.facts);
      const hooks = db
        .prepare(
          `SELECT sum(kind='agentStop') AS turns,
        sum(kind='postToolUse') AS successes, sum(kind='postToolUseFailure') AS failures
        FROM observations WHERE task = ? GROUP BY task`,
        )
        .get(args[0]);
      return hooks ? { ...facts, hooks } : facts;
    }
    case 'report': {
      const window = args.map(Number);
      const { completed, ...summary } = report(db, ...window);
      summary.pendingSessions = pending(db, ...window);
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
  const gitDir = git('--path-format=absolute', '--git-common-dir');
  const directory = join(gitDir, 'agent-feedback');
  const file = join(directory, 'project.sqlite');
  const setup = action === 'enable' || action === 'enable-hooks';
  const hook = action === 'hook';
  if (hook && !existsSync(file)) return;
  if (setup) mkdirSync(directory, { mode: 0o700, recursive: true });
  check(existsSync(directory), 'Collection not enabled in this repository');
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
  } else check(setup, 'Missing feedback database');
  const readOnly = ['show', 'report', 'restore'].includes(action);
  // Never wait for an input stream under the writer lock.
  const event = action === 'record' || action === 'copilot' || hook ? input() : undefined;
  const db = new DatabaseSync(file, { readOnly, timeout: 5000 });
  try {
    db.exec(readOnly ? 'BEGIN' : 'PRAGMA secure_delete=ON; BEGIN IMMEDIATE');
    const version = db.prepare('PRAGMA user_version').get().user_version;
    check(version === 1 || (version === 0 && setup), 'Unsupported feedback schema');
    const result = execute(db, event);
    db.exec('COMMIT');
    console.log(JSON.stringify(hook ? {} : { version: 1, ...result }));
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
