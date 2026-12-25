import { createHmac, generateKeyPairSync } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import worker, { candidate, Delivery, eligible } from './preview-router/worker.mjs';
import registry from './preview-router/registry.mjs';

const repository = { id: 1128220786, full_name: 'olveryu/WerewolfGameJudge' };
const run = {
  id: 123,
  run_attempt: 2,
  head_sha: 'd'.repeat(40),
  head_branch: 'main',
  head_repository: { id: 5 },
  event: 'pull_request',
  path: '.github/workflows/ci-pr.yml',
  display_title: 'PR #713 · game',
  conclusion: 'success',
};
const payload = { repository, installation: { id: 14 }, action: 'completed', workflow_run: run };
const pull = {
  number: 713,
  base: { ref: 'main' },
  state: 'open',
  labels: [],
  head: { ref: 'main', repo: { id: 5 }, sha: run.head_sha },
};
afterEach(() => vi.unstubAllGlobals());

it('ignores cancellations, main pushes, unrelated labels and ordinary closes before dispatch', async () => {
  for (const change of [
    { conclusion: 'cancelled' },
    { conclusion: 'skipped' },
    { event: 'push' },
    { path: '.github/workflows/ci.yml' },
  ])
    expect(
      candidate('workflow_run', { ...payload, workflow_run: { ...run, ...change } }),
    ).toBeNull();
  expect(
    candidate('workflow_run', { ...payload, repository: { ...repository, id: 2 } }),
  ).toBeNull();
  const close = { repository, action: 'closed', pull_request: pull };
  expect(candidate('pull_request', close)).toBeNull();
  expect(
    candidate('pull_request', { ...close, action: 'unlabeled', label: { name: 'docs' } }),
  ).toBeNull();
  const label = { name: 'full-stack-preview' };
  for (const event of [
    { ...close, pull_request: { ...pull, labels: [label] } },
    { ...close, action: 'unlabeled', label },
  ])
    expect(candidate('pull_request', event)).toEqual({ operation: 'cleanup', pr: '713' });
  const inputs = candidate('workflow_run', payload);
  expect(await eligible(inputs, run, async () => ({ ...pull, state: 'closed' }))).toBe(false);
  const local = { ...run, head_repository: repository };
  expect(
    await eligible(
      candidate('workflow_run', { ...payload, workflow_run: local }),
      local,
      async () => ({ ...pull, head: { ...pull.head, repo: repository } }),
    ),
  ).toBe(false);
});

function harness() {
  const env = {
    MODE: 'observe',
    WEBHOOK_SECRET: 'fixture',
    APP_ID: '1',
    APP_PRIVATE_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
      type: 'pkcs1',
      format: 'pem',
    }),
  };
  const deliveries = new Map();
  env.DELIVERIES = {
    idFromName: (id) => id,
    get: (id) => {
      if (!deliveries.has(id)) {
        const storage = new Map();
        storage.put = storage.set;
        storage.deleteAll = storage.clear;
        storage.transaction = (fn) => fn(storage);
        storage.setAlarm = vi.fn();
        deliveries.set(id, new Delivery({ storage, blockConcurrencyWhile: (fn) => fn() }, env));
      }
      return { fetch: (url, init) => deliveries.get(id).fetch(new Request(url, init)) };
    },
  };
  return { env, deliveries };
}

it('authenticates raw bytes, persists before I/O, and recovers a lost dispatch response', async () => {
  const { env, deliveries } = harness();
  const dispatch = vi.fn();
  vi.stubGlobal('fetch', async (url, init) => {
    if (url.endsWith('/14/access_tokens')) return Response.json({ token: 'fixture' });
    if (url.endsWith('/pulls/713')) return Response.json(pull);
    if (url.endsWith('/actions/runs/123')) return Response.json(run);
    if (url.includes('ci-pr.yml/runs?'))
      return Response.json({ total_count: 1, workflow_runs: [{ ...run, conclusion: 'failure' }] });
    if (url.includes('/attempts/2/jobs?'))
      return Response.json({
        total_count: 3,
        jobs: [
          { name: 'ci-gate', conclusion: 'success' },
          { name: 'fork-preview-build', conclusion: 'success' },
          { name: 'full-stack-build / build', conclusion: 'failure' },
        ],
      });
    if (url.includes('fork-preview.yml/runs?'))
      return Response.json({
        workflow_runs: [{ id: 911, display_title: 'Preview · fork PR #713 · 123-2' }],
      });
    if (url.endsWith('/fork-preview.yml/dispatches')) {
      dispatch(JSON.parse(init.body));
      throw new Error('connection interrupted');
    }
    throw new Error(url);
  });
  const body = JSON.stringify(payload);
  const signature = createHmac('sha256', env.WEBHOOK_SECRET).update(body).digest('hex');
  const send = (text = body) =>
    worker.fetch(
      new Request('https://example.org/github', {
        method: 'POST',
        body: text,
        headers: { 'x-hub-signature-256': `sha256=${signature}`, 'x-github-event': 'workflow_run' },
      }),
      env,
    );
  expect((await send(body + ' ')).status).toBe(401);
  expect((await send()).status).toBe(202);
  for (const delivery of deliveries.values()) await delivery.alarm();
  expect(dispatch).not.toHaveBeenCalled();
  env.MODE = 'live';
  await send();
  await send();
  expect(dispatch).not.toHaveBeenCalled();
  expect(deliveries.size).toBe(4);
  const fork = [...deliveries.values()][2];
  await expect(fork.alarm()).rejects.toThrow('connection interrupted');
  await fork.alarm();
  await [...deliveries.values()][3].alarm();
  expect(dispatch).toHaveBeenCalledExactlyOnceWith({
    ref: 'main',
    inputs: { operation: 'fork', pr: '713', sha: run.head_sha, run_id: '123', attempt: '2' },
  });
});

it('joins same-second completions even when the higher-ID build saw pending CI', async () => {
  const { env, deliveries } = harness();
  env.MODE = 'live';
  const actor = { id: 1 };
  const label = { name: 'full-stack-preview' };
  const time = '2026-12-20T12:00:00Z';
  const ci = {
    ...run,
    head_repository: repository,
    actor,
    triggering_actor: actor,
    created_at: time,
    updated_at: time,
  };
  const standalone = {
    ...ci,
    id: 456,
    path: '.github/workflows/preview-build.yml',
    display_title: 'Build full-stack PR #713',
  };
  const pr = {
    ...pull,
    user: actor,
    head: { ...pull.head, repo: repository },
    base: { ref: 'main', repo: { owner: actor } },
    labels: [label],
  };
  const dispatch = vi.fn();
  let ready = false;
  let unavailable = true;
  vi.stubGlobal('fetch', async (url, init) => {
    if (url.endsWith('/14/access_tokens')) return Response.json({ token: 'fixture' });
    if (url.endsWith('/pulls/713')) return Response.json(pr);
    if (url.includes('/issues/713/events?'))
      return Response.json([{ id: 10, event: 'labeled', actor, label, created_at: time }]);
    if (url.endsWith('/runs/123')) return Response.json(ci);
    if (url.endsWith('/runs/456')) return Response.json(standalone);
    if (url.includes('ci-pr.yml/runs?'))
      return Response.json({
        total_count: 1,
        workflow_runs: [ready ? ci : { ...ci, conclusion: null }],
      });
    if (url.includes('preview-build.yml/runs?'))
      return Response.json({ total_count: 1, workflow_runs: [standalone] });
    if (url.includes('/attempts/2/jobs?'))
      return Response.json({ total_count: 1, jobs: [{ name: 'ci-gate', conclusion: 'success' }] });
    if (url.includes('/456/artifacts?'))
      return Response.json({
        total_count: 1,
        artifacts: [{ id: 555, name: 'stack-713-2', expired: false }],
      });
    if (url.includes('fork-preview.yml/runs?'))
      return Response.json({
        workflow_runs: [{ id: 999, display_title: 'Preview · stack PR #713 · 456-2' }],
      });
    if (url.endsWith('/dispatches')) {
      if (unavailable) throw new Error('dispatch unavailable');
      dispatch(JSON.parse(init.body).inputs);
      return new Response(null, { status: 204 });
    }
    throw new Error(url);
  });
  const send = async (event) => {
    const body = JSON.stringify({ ...payload, workflow_run: event });
    await worker.fetch(
      new Request('https://example.org/github', {
        method: 'POST',
        body,
        headers: {
          'x-hub-signature-256': `sha256=${createHmac('sha256', env.WEBHOOK_SECRET).update(body).digest('hex')}`,
          'x-github-event': 'workflow_run',
        },
      }),
      env,
    );
  };
  await send(standalone);
  await [...deliveries.values()][0].alarm();
  ready = true;
  await send(ci);
  const source = [...deliveries.values()][1];
  await source.alarm();
  expect(deliveries.size).toBe(3);
  const pair = [...deliveries.values()][2];
  await expect(pair.alarm()).rejects.toThrow('dispatch unavailable');
  await expect(pair.alarm({ retryCount: 6 })).rejects.toThrow('retries exhausted');
  unavailable = false;
  await send(ci);
  await source.alarm();
  expect(pair.state.storage.get('receipt').failed).toBe(false);
  await pair.alarm();
  const scheduled = pair.state.storage.setAlarm.mock.calls.length;
  await send(standalone);
  await [...deliveries.values()][0].alarm();
  expect(pair.state.storage.setAlarm).toHaveBeenCalledTimes(scheduled);
  expect(dispatch).toHaveBeenCalledExactlyOnceWith({
    operation: 'stack',
    pr: '713',
    run_id: '456',
    attempt: '2',
    sha: run.head_sha,
  });
});

it('schedules cleanup only for abandoned resources and closed PR caches, never main caches', async () => {
  const { env, deliveries } = harness();
  const entries = [{ ref: 'refs/heads/main' }];
  const rows = [];
  env.STATUS = {
    fetch: (url) =>
      registry.fetch(new Request(url), {
        REGISTRY: { prepare: () => ({ all: async () => ({ results: rows }) }) },
      }),
  };
  env.INSTALLATION_ID = '14';
  env.MODE = 'live';
  const dispatched = [];
  vi.stubGlobal('fetch', async (url, init) => {
    if (url.endsWith('/14/access_tokens')) return Response.json({ token: 'fixture' });
    if (url.includes('/actions/caches?')) return Response.json({ actions_caches: entries });
    if (url.includes('/app/hook/deliveries?'))
      return Response.json([
        {
          event: 'workflow_run',
          delivered_at: new Date().toISOString(),
          id: 11,
          guid: 'a',
          status: 'OK',
        },
        {
          event: 'workflow_run',
          delivered_at: new Date().toISOString(),
          id: 12,
          guid: 'b',
          status: 'Invalid HTTP Response',
        },
      ]);
    if (url.endsWith('/app/hook/deliveries/12/attempts'))
      return new Response(null, { status: 202 });
    if (url.endsWith('/pulls/713')) return Response.json({ ...pull, state: 'closed' });
    if (url.endsWith('/pulls/714'))
      return Response.json({
        ...pull,
        base: { ref: 'main', repo: { owner: { id: 1 } } },
        labels: [{ name: 'full-stack-preview' }],
      });
    if (url.includes('/issues/714/events?'))
      return Response.json([
        {
          id: 12,
          event: 'labeled',
          label: { name: 'full-stack-preview' },
          actor: { id: 1 },
          created_at: '2026-12-20T12:00:00Z',
        },
      ]);
    if (url.includes('/issues/714/comments?'))
      return Response.json([
        {
          user: { login: 'github-actions[bot]' },
          body: '<!-- wwgj-full-stack:wwgj-pv-714-333-1 -->',
        },
      ]);
    if (url.endsWith('/dispatches')) {
      dispatched.push(JSON.parse(init.body).inputs);
      return new Response(null, { status: 204 });
    }
    throw new Error(url);
  });
  const event = { scheduledTime: Date.now() };
  await worker.scheduled(event, env);
  expect(deliveries.size).toBe(0);
  rows.push({ pr: '714', pending: 0, live: 'wwgj-pv-714-333-1' });
  await worker.scheduled(event, env);
  expect(deliveries.size).toBe(0);
  entries.push({ ref: 'refs/pull/713/merge' }, { ref: 'refs/pull/714/merge' });
  rows.push({ pr: '713', pending: 1 });
  await worker.scheduled(event, env);
  for (const delivery of deliveries.values()) await delivery.alarm();
  expect(dispatched).toEqual(
    expect.arrayContaining([{ operation: 'cleanup', pr: '713' }, { pr: '713' }]),
  );
  expect(dispatched).toHaveLength(2);
});
