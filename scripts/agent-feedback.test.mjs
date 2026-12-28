import { execFile, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';

import { attachCopilot } from './agent-feedback.mjs';
import { copilot, project, recap } from './lib/agent-events.mjs';
import { gitFixture } from './lib/gitFixture.mjs';

const copy = gitFixture(() => {});
const cli = resolve('scripts/agent-feedback.mjs');
const sha = '221f4b5beb1477811da28e426a55e8a09381a4bc';
const a = 'a'.repeat(32);
const b = 'b'.repeat(32);
const state = (kind, at) => ({ kind, at, sha });

function fixture(t) {
  const { cwd, env, git, root } = copy(t);
  function run(args, event, error, directory = cwd) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: directory,
      env,
      encoding: 'utf8',
      input: JSON.stringify(event),
    });
    if (error) {
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(error);
      return;
    }
    expect(result.status, result.stderr).toBe(0);
    if (args[0] === 'hook' && !result.stdout) return;
    return JSON.parse(result.stdout);
  }
  const record = (event, task = a) => run(['record', task], event);
  return { cwd, env, run, record, git, root };
}

test('project hooks share only linked worktrees and never infer a terminal outcome', (t) => {
  const { cwd, root, git, run } = fixture(t);
  git('commit', '--allow-empty', '-qm', 'seed');
  const linked = resolve(root, 'linked');
  git('worktree', 'add', '-q', '--detach', linked);
  const file = resolve(cwd, '.git/agent-feedback/project.sqlite');
  const event = {
    sessionId: 'private-session',
    timestamp: 10,
    cwd: linked,
    initialPrompt: 'private-text',
  };
  const hooks = JSON.parse(readFileSync('.github/hooks/engineering-feedback.json', 'utf8')).hooks;
  function send(kind, timestamp, data) {
    const command = hooks[kind][0].command.split(' ');
    expect(command.slice(0, 2)).toEqual(['node', 'scripts/agent-feedback.mjs']);
    return run(command.slice(2), { ...event, timestamp, ...data }, undefined, linked);
  }
  send('sessionStart', 10);
  expect(existsSync(file)).toBe(false);
  run(['enable']);
  send('sessionStart', 10);
  const report = () => run(['report', 1, Date.now() + 1000, 10]);
  expect(report().pendingSessions).toEqual([]);
  run(['enable-hooks']);
  run(['hook', 'sessionStart'], event, 'outside worktree');
  send('sessionStart', 11);
  send('postToolUse', 12, {
    toolResult: { resultType: 'success', textResultForLlm: 'private-result' },
  });
  send('postToolUseFailure', 12, { error: 'private-error' });
  expect(send('agentStop', 13)).toEqual({});
  const snapshot = report();
  expect(snapshot.completed).toBe(0);
  expect(snapshot.pendingSessions).toMatchObject([
    { starts: 1, successes: 1, failures: 1, turns: 1 },
  ]);
  const { session, snapshot: token } = snapshot.pendingSessions[0];
  run(['finish', session, 'success'], undefined, 'No pending');
  const { task } = run(['finish', token, 'success']);
  expect(run(['show', task])).toMatchObject({
    state: 'success',
    friction: { tool: 1 },
    durations: null,
    hooks: { turns: 1, successes: 1, failures: 1 },
  });
  run(['finish', token, 'success'], undefined, 'No pending');
  send('agentStop', 14);
  run(['disable']);
  send('postToolUseFailure', 15);
  expect(report().pendingSessions).toMatchObject([{ turns: 1, failures: 0 }]);
  expect(readFileSync(file).toString()).not.toContain('private-');
  git('worktree', 'remove', linked);
  expect(report().completed).toBe(1);
  run(['purge']);
  expect(report().pendingSessions).toEqual([]);
});

function hookFixture(t) {
  const context = fixture(t);
  const { cwd, env, git, run } = context;
  git('commit', '--allow-empty', '-qm', 'seed');
  env.COPILOT_AGENT_SESSION_ID = 'private-host';
  const send = (kind, timestamp, sessionId = env.COPILOT_AGENT_SESSION_ID) =>
    run(['hook', kind], { cwd, timestamp, sessionId, toolResult: { resultType: 'success' } });
  const report = () => run(['report', 1, Date.now() + 1000, 10]);
  return { ...context, send, report, file: resolve(cwd, '.git/agent-feedback/project.sqlite') };
}

test('stop summaries survive reordered and duplicated deliveries, old writers and old purge', (t) => {
  const { file, run, send, report } = hookFixture(t);
  run(['enable']);
  const legacy = new DatabaseSync(file);
  t.onTestFinished(() => legacy.close());
  legacy.exec(
    "UPDATE settings SET enabled=2; INSERT INTO observations VALUES ('old',5,'agentStop','legacy',NULL)",
  );
  expect(report().turnsAvailable).toBe(false);
  send('agentStop', 30);
  send('agentStop', 30);
  send('postToolUse', 12);
  send('postToolUseFailure', 23);
  send('agentStop', 20);
  send('sessionStart', 10);
  const { snapshot } = report().pendingSessions[0];
  send('postToolUse', 20);
  run(['finish', snapshot, 'success'], undefined, 'No pending');
  legacy.exec("INSERT INTO observations VALUES ('old',4,'postToolUseFailure','legacy',NULL)");
  expect(legacy.prepare('PRAGMA user_version').get().user_version).toBe(1);
  expect(legacy.prepare('SELECT COUNT(*) AS n FROM turn_facts').get().n).toBe(3);
  expect(report()).toMatchObject({
    completed: 0,
    candidates: [],
    turns: [
      { at: 30, previous: 20, successes: 0, failures: 1, stops: 2 },
      { at: 20, previous: null, starts: 1, successes: 2, failures: 0, stops: 1 },
      { at: 5, previous: null, failures: 1 },
    ],
  });
  run(['begin']);
  legacy.exec('UPDATE settings SET enabled=0; DELETE FROM observations');
  expect(report()).toMatchObject({ turns: [], unconfirmed: [] });
});

test('host and task must both match; tails, missed declarations and late failures cannot spill', (t) => {
  const { file, env, run, send, report } = hookFixture(t);
  expect(run(['begin'])).toMatchObject({ hooks: false });
  expect(existsSync(file)).toBe(false);
  run(['enable-hooks']);
  send('sessionStart', 10, 'private-other');
  run(['begin'], undefined, 'matching sessionStart');
  send('sessionStart', 11);
  const { task } = run(['begin']);
  run(['record', task], state('success', 12), 'bound hook task');
  run(['begin'], undefined, 'unresolved');
  const [{ since }] = report().unconfirmed;
  send('postToolUseFailure', since + 1);
  delete env.COPILOT_AGENT_SESSION_ID;
  run(['outcome', task, 'success'], undefined, 'no host');
  env.COPILOT_AGENT_SESSION_ID = 'private-other';
  run(['outcome', task, 'success'], undefined, 'wrong host');
  env.COPILOT_AGENT_SESSION_ID = 'private-host';
  run(['outcome', task, 'waiting']);
  expect(report().unconfirmed).toMatchObject([{ state: 'waiting' }]);
  run(['outcome', task, 'blocked']);
  expect(report()).toMatchObject({
    completed: 0,
    candidates: [],
    unconfirmed: [{ state: 'blocked' }],
  });
  run(['outcome', task, 'failure']);
  const { ended } = run(['show', task]);
  send('postToolUse', ended + 1);
  send('agentStop', ended + 2);
  send('postToolUseFailure', since + 2);
  expect(run(['outcome', task, 'failure']).duplicate).toBe(true);
  run(['outcome', task, 'success'], undefined, 'Conflicting');
  const second = run(['begin']).task;
  expect(report()).toMatchObject({
    completed: 1,
    candidates: [],
    outsideSample: { late: 1 },
    unconfirmed: [{ task: second, state: 'unknown' }],
    turns: [{ successes: 1, failures: 2 }],
  });
  run(['recover', second, 'success'], undefined, 'final stop');
  send('agentStop', Date.now());
  run(['recover', second, 'cancel']);
  expect(run(['show', task])).toMatchObject({
    state: 'failure',
    hooks: { failures: 1, successes: 0 },
  });
  expect(report()).toMatchObject({ completed: 1, cancelled: 1, candidates: [], unconfirmed: [] });
  expect(readFileSync(file).toString()).not.toContain('private-');
});

test('concurrent declarations and hook retries commit one task without inventing unique calls', async (t) => {
  const { cwd, env, run, send, report } = hookFixture(t);
  run(['enable-hooks']);
  send('sessionStart', 10);
  const { task } = run(['begin']);
  const timestamp = Date.now();
  function invoke(args, event) {
    return new Promise((accept, reject) => {
      const child = execFile(process.execPath, [cli, ...args], { cwd, env }, (error, stdout) => {
        if (error) reject(error);
        else accept(JSON.parse(stdout));
      });
      child.stdin.end(JSON.stringify(event));
    });
  }
  const stop = () =>
    invoke(['hook', 'agentStop'], { cwd, timestamp, sessionId: env.COPILOT_AGENT_SESSION_ID });
  const close = () => invoke(['outcome', task, 'success']);
  const results = await Promise.all([stop(), close(), close(), stop()]);
  expect(results.filter((result) => result.duplicate)).toHaveLength(1);
  expect(report()).toMatchObject({ completed: 1, turns: [{ stops: 2 }], unconfirmed: [] });
  const another = run(['begin']).task;
  run(['outcome', another, 'unknown']);
  expect(report()).toMatchObject({
    completed: 1,
    unconfirmed: [{ state: 'unknown' }],
    candidates: [],
  });
});

test('SDK subscriptions stop, deduplicate provider calls and distinguish unavailable cache counters', (t) => {
  const { cwd, run, record } = fixture(t);
  run(['enable']);
  record(state('start', 1));
  const listeners = new Map();
  const stop = attachCopilot(
    {
      on(type, listener) {
        listeners.set(type, listener);
        return () => listeners.delete(type);
      },
    },
    cwd,
    a,
  );
  const emit = (type, id, data) =>
    listeners.get(type)({ type, id, data, timestamp: '1970-01-01T00:00:00.010Z' });
  for (const id of ['first', 'repeat'])
    emit('assistant.usage', id, {
      apiCallId: 'same',
      duration: 8,
      inputTokens: 12,
      cacheDetailsReported: false,
      cacheReadTokens: 0,
    });
  emit('tool.execution_start', 'call', { toolCallId: 'tool' });
  emit('tool.execution_complete', 'result', { toolCallId: 'tool', success: false });
  stop();
  expect(listeners.size).toBe(0);
  record(state('success', 20));
  expect(run(['show', a])).toMatchObject({
    requests: 1,
    modelMs: 8,
    tokens: { inputTokens: 12, cacheReadTokens: null },
    friction: { tool: 1 },
    durations: { toolMs: 0 },
  });
});

test('private opt-in, concurrent SDK replay, missing telemetry, cleanup and isolation', async (t) => {
  const { cwd, env, run, record } = fixture(t);
  run(['show', a], undefined, 'not enabled');
  run(['enable']);
  record(state('start', 1));
  const event = {
    type: 'assistant.usage',
    id: 'private-request',
    timestamp: '1970-01-01T00:00:00.010Z',
    data: { inputTokens: 20, cacheReadTokens: 0, prompt: 'private-prompt' },
  };
  const writes = await Promise.all(
    [1, 2, 3].map(
      () =>
        new Promise((accept, reject) => {
          const child = execFile(
            process.execPath,
            [cli, 'copilot', a],
            { cwd, env },
            (error, stdout) => {
              if (error) reject(error);
              else accept(JSON.parse(stdout).duplicate);
            },
          );
          child.stdin.end(JSON.stringify(event));
        }),
    ),
  );
  expect(writes.sort()).toEqual([false, true, true]);
  expect(record(copilot(event)).duplicate).toBe(true);
  run(['record', a], { ...copilot(event), inputTokens: 21 }, 'Conflicting replay');
  for (const type of ['assistant.turn_end', 'session.idle', 'session.shutdown']) {
    expect(run(['copilot', a], { ...event, type, id: type }).state).toBe('running');
  }
  record(state('success', 20));
  expect(run(['show', a])).toMatchObject({
    requests: 1,
    tokens: { inputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: null, outputTokens: null },
  });
  const file = resolve(cwd, '.git/agent-feedback/project.sqlite');
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(readFileSync(file).toString()).not.toContain('private-');
  fixture(t).run(['show', a], undefined, 'not enabled');
  run(['purge'], undefined, 'Disable');
  run(['disable']);
  run(['record', a], event, 'disabled');
  run(['purge']);
  run(['show', a], undefined, 'not found');
});

test('terminal facts are recomputed after late events; interruption and cancellation are not success', (t) => {
  const { run, record } = fixture(t);
  run(['enable']);
  expect(record(state('failure', 100)).state).toBe('incomplete');
  record(state('interrupt', 60));
  expect(record(state('start', 1)).state).toBe('incomplete');
  expect(record(state('resume', 90)).state).toBe('failure');
  const event = (kind, id, at) => record({ kind, id, at, failed: true });
  event('end', 'one', 30);
  expect(run(['show', a]).durations).toBeNull();
  event('begin', 'one', 10);
  event('begin', 'two', 20);
  event('end', 'two', 40);
  event('wait', 'human', 25);
  event('continue', 'human', 50);
  expect(run(['show', a])).toMatchObject({
    pausedMs: 30,
    durations: { toolMs: 30, waitMs: 25, waitOnlyMs: 10, observedMs: 40 },
    friction: { tool: 2, interrupt: 1 },
    tokens: { inputTokens: null },
  });
  run(['record', a], state('success', 101), 'Conflict');
  record(state('start', 1), b);
  expect(record(state('pause', 2), b).state).toBe('pause');
  expect(record(state('cancel', 3), b).state).toBe('cancel');
  expect(run(['report', 1, 101, 5])).toMatchObject({ completed: 1, cancelled: 1, candidates: [] });
});

test('PR 752: draft block, cancelled and failed runs survive identical SHA and attempt', () => {
  const job = (run, number, conclusion, draft = false, gate = false, attempt = 1) =>
    project({ kind: 'ci', at: 2, run, attempt, job: number, head: sha, draft, gate, conclusion });
  const facts = recap([
    state('start', 1),
    job(52190558999, 1, 'failure', true, true),
    job(52194318208, 2, 'cancelled'),
    job(52194372631, 3, 'failure'),
    job(52194372631, 4, 'failure'),
    job(52194372631, 5, 'success', false, false, 2),
    job(52194372631, 6, 'failure', null, true),
    state('success', 3),
  ]);
  expect(facts.jobs.map(({ result }) => result)).toEqual([
    'draft-block',
    'cancelled',
    'failure',
    'failure',
    'success',
    'unknown',
  ]);
  expect(facts.friction).toEqual({ ci: 2 });
  expect(job(52194372631, 3, 'failure').checkout).toBeNull();
});

test('report sums model costs without adding cache; missing counters and job times stay unknown', (t) => {
  const { run, record } = fixture(t);
  run(['enable']);
  const ci = {
    kind: 'ci',
    at: 80,
    run: 1,
    attempt: 1,
    job: 1,
    head: sha,
    draft: false,
    gate: false,
    conclusion: 'success',
  };
  expect(() => project({ ...ci, queuedAt: 60, startedAt: 50 })).toThrow('timeline');
  for (const task of [a, b]) {
    record(state('start', 1), task);
    record(
      { kind: 'usage', at: 30, id: 'one', inputTokens: 20, cacheReadTokens: 15, durationMs: 10 },
      task,
    );
    record(task === a ? { ...ci, queuedAt: 40, startedAt: 55 } : ci, task);
    record(state('success', 100), task);
  }
  expect(run(['show', a]).jobs[0]).toMatchObject({ queueMs: 15, executionMs: 25 });
  expect(run(['show', b]).jobs[0]).toMatchObject({ queueMs: null, executionMs: null });
  const report = () => run(['report', 1, 101, 2]).totals;
  expect(report()).toMatchObject({
    modelMs: 20,
    wallMs: 198,
    requests: 2,
    tokens: { inputTokens: 40, cacheReadTokens: 30, outputTokens: null },
  });
  record({ kind: 'usage', at: 35, id: 'partial' });
  expect(report()).toMatchObject({ modelMs: null, tokens: { inputTokens: null } });
});

test('bounded read-only report counts tasks not retries; approval binds one current evidence set', (t) => {
  const { run, record } = fixture(t);
  run(['enable']);
  for (const task of [a, b]) {
    record(state('start', 1), task);
    for (const id of ['x', 'y']) record({ kind: 'friction', id, reason: 'retry', at: 2 }, task);
    record(state(task === a ? 'success' : 'failure', task === a ? 10 : 20), task);
  }
  const window = [10, 21, 2];
  const query = ['report', ...window];
  expect(run(['report', 10, 20, 2]).candidates).toEqual([]);
  expect(run(['report', 10, 21, 1])).toMatchObject({ truncated: true, candidates: [] });
  run(['report', 10, 21, 101], undefined, 'limit');
  const {
    candidates: [item],
  } = run(query);
  expect(item).toMatchObject({ id: 'OPT-001', count: 2, failures: 1, status: 'unreviewed' });
  const restore = ['restore', item.id];
  run(restore, undefined, 'not explicitly approved');
  run(['decide', item.id, item.fingerprint, 'approved', ...window]);
  expect(run(restore).completed).toHaveLength(2);
  run(['restore', 'OPT-002'], undefined, 'not explicitly approved');
  record({ kind: 'friction', reason: 'selection', id: 'late', at: 5 });
  run(restore, undefined, 'Stale evidence');
  expect(run(query).candidates[0]).toMatchObject({ prior: 'approved', status: 'unreviewed' });
});
