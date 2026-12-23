import { createHmac, generateKeyPairSync } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import worker, { candidate, Delivery, eligible } from './preview-router/worker.mjs';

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

it('ignores non-successes, main pushes, unrelated labels and ordinary closes before dispatch', async () => {
  for (const change of [
    { conclusion: 'cancelled' },
    { conclusion: 'failure' },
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

it('authenticates raw bytes and dispatches a fork attempt only once to main', async () => {
  const env = {
    MODE: 'observe',
    WEBHOOK_SECRET: 'fixture',
    APP_ID: '1',
    APP_PRIVATE_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
      type: 'pkcs1',
      format: 'pem',
    }),
  };
  const storage = new Map();
  storage.put = storage.set;
  storage.setAlarm = vi.fn();
  const delivery = new Delivery({ storage, blockConcurrencyWhile: (fn) => fn() }, env);
  env.DELIVERIES = {
    idFromName: (id) => id,
    get: () => ({ fetch: (url, init) => delivery.fetch(new Request(url, init)) }),
  };
  const dispatch = vi.fn();
  vi.stubGlobal('fetch', async (url, init) => {
    if (url.endsWith('/14/access_tokens')) return Response.json({ token: 'fixture' });
    if (url.endsWith('/pulls/713')) return Response.json(pull);
    if (url.endsWith('/fork-preview.yml/dispatches')) {
      dispatch(JSON.parse(init.body));
      return new Response(null, { status: 204 });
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
  expect(await (await send()).text()).toContain('observe');
  expect(dispatch).not.toHaveBeenCalled();
  env.MODE = 'live';
  await send();
  await send();
  expect(dispatch).toHaveBeenCalledExactlyOnceWith({
    ref: 'main',
    inputs: { operation: 'fork', pr: '713', sha: run.head_sha, run_id: '123', attempt: '2' },
  });
});
