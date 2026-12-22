import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, expect, it, onTestFinished, vi } from 'vitest';

import { workerConfig } from './stack-cloud.mjs';
import { publish, reconcile } from './stack-lifecycle.mjs';
import { checkCapacity, openRegistry } from './stack-registry.mjs';
import { requested, review } from './stack-review.mjs';

const name = 'wwgj-pr-713-1234-1';
const build = {
  path: '.github/workflows/preview-build.yml',
  display_title: 'Build full-stack PR #713',
  id: 123,
  event: 'pull_request',
  conclusion: 'success',
  head_sha: 'e'.repeat(40),
  head_repository: { id: 5 },
  head_branch: 'feature',
  run_attempt: 2,
  run_number: 8,
  updated_at: '2026-12-22T12:30:00Z',
};
const pull = {
  state: 'open',
  user: { id: 10 },
  base: { ref: 'main', repo: { id: 1, owner: { id: 10 } } },
  labels: [{ name: 'full-stack-preview' }],
  head: { ref: 'feature', repo: { id: 5 }, sha: build.head_sha },
};

afterEach(() => vi.unstubAllEnvs());

it.each([
  ['preflight', 'CLOUDFLARE_CLEANUP_API_TOKEN in full-stack-cleanup'],
  ['cleanup', 'CLOUDFLARE_CLEANUP_API_TOKEN in full-stack-cleanup'],
  ['publish', 'CLOUDFLARE_PREVIEW_API_TOKEN'],
])('reports the missing environment secret before %s makes any request', (operation, source) => {
  const result = spawnSync(process.execPath, ['scripts/stack-cloud.mjs', operation], {
    encoding: 'utf8',
    env: {
      GITHUB_REF: 'refs/heads/main',
      CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
      CLOUDFLARE_API_TOKEN: '',
    },
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`${operation}: missing ${source}`);
});

it('binds a fork artifact to its latest CI attempt even when GitHub omits pull_requests', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'preview-event-'));
  try {
    const path = join(directory, 'event.json');
    writeFileSync(path, JSON.stringify({ workflow_run: build }));
    vi.stubEnv('GITHUB_EVENT_PATH', path);
    const ci = {
      ...build,
      path: '.github/workflows/ci-pr.yml',
      id: 456,
      run_number: 6,
      updated_at: '2026-12-22T12:20:00Z',
    };
    const records = {
      'actions/runs/123/artifacts?per_page=100': {
        total_count: 1,
        artifacts: [{ id: 19, name: 'stack-713-2', expired: false }],
      },
      [`actions/workflows/preview-build.yml/runs?event=pull_request&head_sha=${build.head_sha}&per_page=100`]:
        { total_count: 1, workflow_runs: [build] },
      'pulls/713': pull,
      [`actions/workflows/ci-pr.yml/runs?event=pull_request&head_sha=${build.head_sha}&per_page=100`]:
        { total_count: 1, workflow_runs: [ci] },
    };
    const read = async (key) => records[key];
    expect(await review(read, true)).toMatchObject({ pr: '713', ci: '456-2', artifact: '19' });
    vi.stubEnv('PR_NUMBER', '713')
      .stubEnv('CI_REVISION', '456-2')
      .stubEnv('ARTIFACT_ID', '19')
      .stubEnv('PREVIEW_AUTOMATIC', 'false')
      .stubEnv('BUILD_ID', '123');
    await expect(review(read)).resolves.toMatchObject({ sha: build.head_sha });
    const ownerRun = { ...build, actor: { id: 10 } };
    const ownerCi = { ...ci, actor: { id: 10 } };
    const ownerPull = { ...pull, base: { ...pull.base, repo: { id: 5, owner: { id: 10 } } } };
    const ownerRead = async (key) => {
      if (key === 'pulls/713') return ownerPull;
      if (key.startsWith('actions/workflows/'))
        return {
          total_count: 1,
          workflow_runs: [key.includes('/ci-pr.yml/') ? ownerCi : ownerRun],
        };
      return read(key);
    };
    expect(await review(ownerRead, true)).toMatchObject({ automatic: true });
    await expect(review(ownerRead)).rejects.toThrow('approval route changed');
    vi.stubEnv('PREVIEW_AUTOMATIC', 'true');
    await expect(review(ownerRead)).resolves.toMatchObject({ automatic: true });
    await expect(review(read)).rejects.toThrow('approval route changed');
    ownerCi.actor.id = 11;
    expect(await review(ownerRead, true)).toMatchObject({ automatic: false });
    ownerCi.actor.id = 10;
    ownerPull.user = { id: 11 };
    expect(await review(ownerRead, true)).toMatchObject({ automatic: false });
    vi.stubEnv('PREVIEW_AUTOMATIC', 'false');
    writeFileSync(path, JSON.stringify({ workflow_run: ci }));
    expect(await review(read, true)).toBeNull();
    ci.updated_at = build.updated_at;
    expect(await review(read, true)).toMatchObject({ pr: '713', build: '123' });
    ci.updated_at = '2026-12-22T12:40:00Z';
    expect(await review(read, true)).toMatchObject({ pr: '713', build: '123' });
    ci.conclusion = null;
    expect(await review(read, true)).toBeNull();
    await expect(review(read)).rejects.toThrow('both still be successful');
    ci.conclusion = 'success';
    vi.stubEnv('CI_REVISION', '456-1');
    await expect(review(read)).rejects.toThrow('Approved CI');
    records['pulls/713'] = { ...pull, head: { ...pull.head, sha: 'a'.repeat(40) } };
    await expect(review(read)).rejects.toThrow('no longer requested');
    expect(requested(records['pulls/713'])).toBe(true);
    expect(requested({ ...pull, state: 'closed' })).toBe(false);
    expect(requested({ ...pull, labels: [] })).toBe(false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it('never infers ownership from database names alone', async () => {
  const api = async () => [{ name: 'werewolf-db' }, { name, uuid: randomUUID() }];
  await expect(openRegistry(api)).rejects.toThrow('without their registry');
  expect(() => workerConfig('werewolf-api', 'id')).toThrow('Not a preview');
  const config = workerConfig(name, 'id');
  expect(config.r2_buckets.map((bucket) => bucket.bucket_name)).toEqual([name, name]);
  expect(config.d1_databases[0].database_name).toBe(name);
  expect(config).not.toHaveProperty('routes');
  expect(config).not.toHaveProperty('triggers');
});

it('allows staging a replacement but never exceeds the PR or free D1 limit', () => {
  const state = { initialized: true, total: 9, stacks: ['1', '2', '3'].map((pr) => ({ pr })) };
  checkCapacity(state, '2');
  expect(() => checkCapacity(state, '4')).toThrow('capacity');
  expect(() => checkCapacity({ ...state, total: 10 }, '1')).toThrow('capacity');
  expect(() => checkCapacity({ stacks: [], total: 9, initialized: false }, '1')).toThrow(
    'capacity',
  );
});

function fixture() {
  const db = new DatabaseSync(':memory:');
  onTestFinished(() => db.close());
  const databases = new Map([['werewolf-db', randomUUID()]]);
  const api = async (path, method, body) => {
    if (path === 'd1/database?per_page=100')
      return Array.from(databases, ([name, uuid]) => ({ name, uuid }));
    if (path === 'd1/database' && method === 'POST') {
      const uuid = randomUUID();
      databases.set(body.name, uuid);
      return { name: body.name, uuid };
    }
    if (path !== `d1/database/${databases.get('wwgj-preview-registry')}/query`)
      throw new Error(`Unexpected management endpoint ${path}`);
    const statement = db.prepare(body.sql);
    if (body.sql.startsWith('SELECT'))
      return [{ success: true, results: statement.all(...body.params) }];
    return [{ success: true, meta: statement.run(...body.params) }];
  };
  const remove = vi.fn(async (stack) => {
    expect(databases.get(stack.name)).toBe(stack.uuid);
    databases.delete(stack.name);
  });
  const deploy = async (revision, check = async () => {}) =>
    publish(
      await openRegistry(api, '713'),
      { name: revision, pr: '713', sha: build.head_sha },
      async (stack) => `https://${stack.name}-web.example.workers.dev`,
      check,
    );
  const sweep = async (current = pull, show = vi.fn()) =>
    reconcile(await openRegistry(api), remove, async () => current, show);
  return { deploy, sweep, remove, databases, api };
}

it('retains live data after failed approval recheck, then switches and retries only retired resources', async () => {
  const { deploy, sweep, remove, databases, api } = fixture();
  const first = await deploy(name);
  const show = vi.fn();
  await sweep(pull, show);
  expect(show).toHaveBeenCalledWith('713', expect.objectContaining({ site: first }));
  const rejected = 'wwgj-pr-713-1235-1';
  await expect(
    deploy(rejected, async () => {
      throw new Error('head changed');
    }),
  ).rejects.toThrow('head changed');
  await sweep();
  expect(databases.has(name)).toBe(true);
  expect(databases.has(rejected)).toBe(false);
  const next = 'wwgj-pr-713-1236-1';
  await deploy(next);
  remove.mockRejectedValueOnce(new Error('bucket not empty'));
  await expect(sweep()).rejects.toThrow('hourly sweep');
  expect((await openRegistry(api)).stacks.map((s) => [s.name, s.state])).toEqual([
    [name, 'retiring'],
    [next, 'live'],
  ]);
  await sweep();
  await sweep();
  expect(databases.has(name)).toBe(false);
  expect(databases.has(next)).toBe(true);
  expect(databases.has('werewolf-db')).toBe(true);
  expect(remove).toHaveBeenCalledTimes(3);
});

it.each([
  { ...pull, state: 'closed' },
  { ...pull, labels: [] },
])('retires on close or unlabel even when the comment cannot be updated', async (current) => {
  const { deploy, sweep, databases, remove } = fixture();
  await deploy(name);
  const unavailable = async () => {
    throw new Error('missing comment permission');
  };
  await expect(sweep(pull, unavailable)).rejects.toThrow('reconciliation');
  expect(remove).not.toHaveBeenCalled();
  await expect(sweep(current, unavailable)).rejects.toThrow('reconciliation');
  await sweep(current);
  expect(remove).toHaveBeenCalledTimes(1);
  expect([...databases.keys()]).toEqual(['werewolf-db', 'wwgj-preview-registry']);
});
