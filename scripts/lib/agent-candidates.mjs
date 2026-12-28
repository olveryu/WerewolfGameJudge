import { check, digest, totals } from './agent-events.mjs';

// IDs are permanent, not positions in the current ranking.
const ids = {
  retry: 'OPT-001',
  routing: 'OPT-002',
  approval: 'OPT-003',
  selection: 'OPT-004',
  tool: 'OPT-005',
  ci: 'OPT-006',
  interrupt: 'OPT-007',
};

/** Rank by independent completed tasks, never by retry or shard volume. */
export function report(db, from, until, limit) {
  check(
    Number.isSafeInteger(from) && from > 0 && Number.isSafeInteger(until) && until > from,
    'Expected bounded UTC window [from, until) in epoch milliseconds',
  );
  check(Number.isInteger(limit) && limit > 0 && limit <= 100, 'Expected task limit 1..100');
  const rows = db
    .prepare(
      `SELECT task, facts FROM tasks WHERE ended >= ? AND ended < ?
    ORDER BY ended DESC, task LIMIT ?`,
    )
    .all(from, until, limit + 1);
  const tasks = rows.slice(0, limit).map(({ task, facts }) => ({ task, ...JSON.parse(facts) }));
  const completed = tasks.filter(({ state }) => state !== 'cancel');
  const candidates = [];
  for (const [reason, id] of Object.entries(ids)) {
    const evidence = completed.filter(({ friction }) => friction[reason]);
    if (evidence.length < 2) continue;
    const fingerprint = digest([id, completed]);
    const decision = db.prepare('SELECT status, fingerprint FROM decisions WHERE id = ?').get(id);
    candidates.push({
      id,
      reason,
      fingerprint,
      count: evidence.length,
      failures: evidence.filter(({ state }) => state === 'failure').length,
      successesWithoutSignal: completed.filter(
        ({ state, friction }) => state === 'success' && !friction[reason],
      ).length,
      status: decision?.fingerprint === fingerprint ? decision.status : 'unreviewed',
      prior: decision?.status ?? null,
      tasks: evidence.map(({ task }) => task),
    });
  }
  candidates.sort(
    (a, b) => b.count - a.count || b.failures - a.failures || a.id.localeCompare(b.id),
  );
  return {
    from,
    until,
    limit,
    sampled: tasks.length,
    truncated: rows.length > limit,
    cancelled: tasks.length - completed.length,
    totals: totals(completed),
    candidates,
    completed,
  };
}

export function decision(db, id, fingerprint, status, window) {
  check(['approved', 'rejected', 'deferred', 'resolved'].includes(status), 'Unknown decision');
  const { candidates } = report(db, ...window);
  check(
    candidates.some((item) => item.id === id && item.fingerprint === fingerprint),
    'Missing or stale evidence; repeat report',
  );
  db.prepare(`INSERT OR REPLACE INTO decisions VALUES (?, ?, ?, ?, ?, ?)`).run(
    id,
    fingerprint,
    status,
    ...window,
  );
}

export function restore(db, id) {
  const row = db.prepare('SELECT * FROM decisions WHERE id = ?').get(id);
  check(row?.status === 'approved', 'Candidate not explicitly approved');
  const { completed, candidates } = report(db, row.since, row.until, row.quota);
  const candidate = candidates.find((item) => item.id === id);
  check(candidate?.fingerprint === row.fingerprint, 'Stale evidence; repeat report and approval');
  return { candidate, from: row.since, until: row.until, completed };
}
