import { randomBytes } from 'node:crypto';

import { check, digest } from './agent-events.mjs';

const terminal = ['success', 'failure', 'cancel'];

function installed(db) {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='turn_facts'").get(),
  );
}

// Keep the v1 observation shape. The trigger also covers deliveries from older worktrees.
// A late stop splits one interval; only that stop and its successor need recomputing.
export function installTurns(db) {
  if (installed(db)) return;
  db.exec(`
    CREATE INDEX observation_time ON observations(session, at, kind);
    CREATE TABLE segments(
      task TEXT PRIMARY KEY, session TEXT NOT NULL, since INTEGER NOT NULL,
      updated INTEGER NOT NULL, until INTEGER, state TEXT NOT NULL, sha TEXT NOT NULL
    );
    CREATE UNIQUE INDEX one_active ON segments(session) WHERE until IS NULL;
    CREATE TABLE turn_facts(
      session TEXT, at INTEGER, previous INTEGER, starts INTEGER, successes INTEGER,
      failures INTEGER, stops INTEGER, PRIMARY KEY(session, at)
    );
    CREATE VIEW turn_counts AS
      SELECT t.session, t.at, t.previous, SUM(o.kind='sessionStart'),
        SUM(o.kind='postToolUse'), SUM(o.kind='postToolUseFailure'), SUM(o.kind='agentStop')
      FROM turn_facts t JOIN observations o ON o.session=t.session
        AND o.at>COALESCE(t.previous,0) AND o.at<=t.at
      GROUP BY t.session,t.at;
    INSERT INTO turn_facts(session,at,previous)
      SELECT session,at,LAG(at) OVER(PARTITION BY session ORDER BY at)
      FROM observations WHERE kind='agentStop' GROUP BY session,at;
    REPLACE INTO turn_facts SELECT * FROM turn_counts;
    CREATE TRIGGER count_turn AFTER INSERT ON observations
      WHEN NEW.kind='agentStop' OR EXISTS(SELECT 1 FROM turn_facts WHERE session=NEW.session AND at>=NEW.at)
      BEGIN
      INSERT OR IGNORE INTO turn_facts(session,at,previous)
        SELECT NEW.session,NEW.at,(SELECT MAX(at) FROM turn_facts WHERE session=NEW.session AND at<NEW.at)
        WHERE NEW.kind='agentStop';
      UPDATE turn_facts SET previous=NEW.at WHERE NEW.kind='agentStop' AND session=NEW.session
        AND at=(SELECT MIN(at) FROM turn_facts WHERE session=NEW.session AND at>NEW.at);
      REPLACE INTO turn_facts SELECT * FROM turn_counts WHERE session=NEW.session
        AND at IN (NEW.at,(SELECT MIN(at) FROM turn_facts WHERE session=NEW.session AND at>NEW.at));
    END;
    CREATE TRIGGER purge_turns AFTER DELETE ON observations
      WHEN NOT EXISTS(SELECT 1 FROM observations WHERE session=OLD.session)
      BEGIN
        DELETE FROM turn_facts WHERE session=OLD.session;
        DELETE FROM segments WHERE session=OLD.session;
      END;
    CREATE TRIGGER protect_segments BEFORE UPDATE OF task ON observations
      WHEN EXISTS(SELECT 1 FROM segments WHERE session=OLD.session)
        AND NOT EXISTS(SELECT 1 FROM segments WHERE session=OLD.session AND task=NEW.task
          AND OLD.at>since AND OLD.at<until)
      BEGIN SELECT RAISE(ABORT,'Use the current task-aware feedback CLI'); END;
  `);
}

function currentSession(db) {
  const value = process.env.COPILOT_AGENT_SESSION_ID;
  check(value && value.length <= 256, 'Unconfirmed: no host session ID');
  const session = digest(value).slice(0, 32);
  check(
    db.prepare("SELECT 1 FROM observations WHERE session=? AND kind='sessionStart'").get(session),
    'Unconfirmed: no matching sessionStart',
  );
  return session;
}

/** Do not let managed input mutate a hook task's frozen facts. */
export function checkManagedTask(db, task) {
  check(
    !installed(db) || !db.prepare('SELECT 1 FROM segments WHERE task=?').get(task),
    'Use outcome for a bound hook task',
  );
}

/** Bind a fresh, non-overlapping task before work. Never adopt an outstanding task implicitly. */
export function beginTask(db, sha) {
  const session = currentSession(db);
  const at = Date.now();
  check(
    !db
      .prepare('SELECT 1 FROM segments WHERE session=? AND (until IS NULL OR until>=?)')
      .get(session, at),
    'Unconfirmed: unresolved task or clock overlap; inspect before continuing',
  );
  check(
    !db.prepare('SELECT 1 FROM observations WHERE session=? AND at>=?').get(session, at),
    'Check observation timestamps before starting',
  );
  const task = randomBytes(16).toString('hex');
  db.prepare("INSERT INTO segments VALUES (?,?,?,?,NULL,'unknown',?)").run(
    task,
    session,
    at,
    at,
    sha,
  );
  return { task, state: 'unknown' };
}

/** Seal an explicit time slice, not the session's entire pending queue. */
export function declareOutcome(db, task, outcome, sha, seal, recovery) {
  check([...terminal, 'waiting', 'blocked', 'unknown'].includes(outcome), 'Invalid outcome');
  const segment = db.prepare('SELECT * FROM segments WHERE task=?').get(task);
  check(segment, 'Unconfirmed: unknown task');
  const { session, since, until, state, updated } = segment;
  if (!recovery) check(currentSession(db) === session, 'Unconfirmed: wrong host session');
  if (until !== null) {
    check(outcome === state, 'Conflicting terminal outcome');
    return { task, state, duplicate: true };
  }
  const at = Date.now();
  check(at > updated, 'Check task clock before declaring');
  const last = db.prepare('SELECT MAX(at) AS at FROM observations WHERE session=?').get(session).at;
  check(last < at, 'Check observation timestamps before declaring');
  if (recovery) {
    check(
      outcome === 'unknown' ||
        (last > since &&
          db
            .prepare("SELECT 1 FROM observations WHERE session=? AND at=? AND kind='agentStop'")
            .get(session, last)),
      'Wait for the final stop before recovery',
    );
  }
  const closed = terminal.includes(outcome) || outcome === 'unknown';
  db.prepare('UPDATE segments SET state=?,updated=?,until=? WHERE task=?').run(
    outcome,
    at,
    closed ? at : null,
    task,
  );
  if (terminal.includes(outcome)) {
    const rows = db
      .prepare(
        `SELECT rowid,at,kind FROM observations
      WHERE session=? AND task IS NULL AND at>? AND at<? ORDER BY at,rowid`,
      )
      .all(session, since, at);
    seal(db, task, outcome, rows, { at: since, sha: segment.sha }, { at, sha });
    db.prepare(
      'UPDATE observations SET task=? WHERE session=? AND task IS NULL AND at>? AND at<?',
    ).run(task, session, since, at);
  }
  return { task, state: outcome, confirmed: terminal.includes(outcome) };
}

function legacyRows(db, session) {
  return db
    .prepare(
      `SELECT rowid,at,kind,sha,task FROM observations
    WHERE session=? ORDER BY at,rowid`,
    )
    .all(session);
}

function snapshot(session, rows) {
  if (rows.some((row) => row.task !== null) || rows.at(-1)?.kind !== 'agentStop') return null;
  return digest([session, rows]).slice(0, 32);
}

/** A terminal operator must review the exact unbound sample; no session-wide retry. */
export function recoverLegacy(db, token, outcome, seal) {
  check(terminal.includes(outcome), 'Expected success, failure or cancel');
  const sessions = db
    .prepare(
      `SELECT DISTINCT session FROM observations o WHERE task IS NULL
    AND NOT EXISTS(SELECT 1 FROM segments s WHERE s.session=o.session)`,
    )
    .all();
  for (const { session } of sessions) {
    const rows = legacyRows(db, session);
    if (snapshot(session, rows) !== token) continue;
    const at = Date.now();
    check(at > rows.at(-1).at, 'Check observation timestamps before finishing');
    const task = randomBytes(16).toString('hex');
    seal(db, task, outcome, rows, rows[0], { at, sha: rows.at(-1).sha });
    db.prepare('UPDATE observations SET task=? WHERE session=?').run(task, session);
    return { task, state: outcome };
  }
  throw new Error('No pending matching snapshot; repeat report and review');
}

/** Separate stop deliveries, unconfirmed tasks, and raw observations outside sealed samples. */
export function hookReport(db, from, until, limit) {
  const ready = installed(db);
  const pendingSessions = db
    .prepare(
      `SELECT session, MIN(at) AS firstAt, MAX(at) AS lastAt,
    SUM(kind='sessionStart') AS starts, SUM(kind='agentStop') AS turns,
    SUM(kind='postToolUse') AS successes, SUM(kind='postToolUseFailure') AS failures
    FROM observations o WHERE task IS NULL ${ready ? 'AND NOT EXISTS(SELECT 1 FROM segments s WHERE s.session=o.session)' : ''}
    GROUP BY session HAVING lastAt>=? AND lastAt<? ORDER BY lastAt DESC,session LIMIT ?`,
    )
    .all(from, until, limit);
  for (const row of pendingSessions)
    row.snapshot = snapshot(row.session, legacyRows(db, row.session));
  if (!ready) return { pendingSessions, turnsAvailable: false };
  const turns = db
    .prepare(
      `SELECT * FROM turn_facts WHERE at>=? AND at<?
    ORDER BY at DESC,session LIMIT ?`,
    )
    .all(from, until, limit + 1);
  const unconfirmed = db
    .prepare(
      `SELECT task,state,since,updated,until FROM segments
    WHERE state IN ('unknown','waiting','blocked') AND updated>=? AND updated<?
    ORDER BY updated DESC,task LIMIT ?`,
    )
    .all(from, until, limit + 1);
  const outsideSample = db
    .prepare(
      `SELECT COUNT(*) AS deliveries,
    COUNT(*) FILTER (WHERE EXISTS(SELECT 1 FROM segments s WHERE s.session=o.session
      AND o.at>s.since AND o.at<s.until AND s.state IN ('success','failure','cancel'))) AS late
    FROM observations o WHERE task IS NULL AND at>=? AND at<?
      AND EXISTS(SELECT 1 FROM segments s WHERE s.session=o.session)
      AND NOT EXISTS(SELECT 1 FROM segments s WHERE s.session=o.session AND s.until IS NULL AND o.at>s.since)`,
    )
    .get(from, until);
  return {
    pendingSessions,
    turnsAvailable: true,
    outsideSample,
    turns: turns.slice(0, limit),
    turnsTruncated: turns.length > limit,
    unconfirmed: unconfirmed.slice(0, limit),
    unconfirmedTruncated: unconfirmed.length > limit,
    observationScope:
      'hook deliveries only; completeness, unique calls, tokens and durations unknown',
  };
}
