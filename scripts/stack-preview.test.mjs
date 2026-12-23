import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, expect, it, onTestFinished, vi } from 'vitest';

import {
  requireNativeResolver,
  retirementPaths,
  uploadPair,
  workerConfig,
} from './stack-cloud.mjs';
import { publish, reconcile } from './stack-lifecycle.mjs';
import { checkCapacity, openRegistry } from './stack-registry.mjs';
import { ownerLabel, requested, review } from './stack-review.mjs';

const name = 'wwgj-pr-713-1234-1';
function dispatch(run) {
  return JSON.stringify({
    inputs: {
      operation: 'stack',
      run_id: String(run.id),
      attempt: String(run.run_attempt),
      sha: run.head_sha,
      pr: '713',
    },
  });
}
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
  actor: { id: 10 },
  triggering_actor: { id: 10 },
  created_at: '2026-12-22T12:15:00Z',
  run_number: 8,
  updated_at: '2026-12-22T12:30:00Z',
};
const pull = {
  state: 'open',
  user: { id: 20 },
  base: { ref: 'main', repo: { id: 1, owner: { id: 10 } } },
  labels: [{ name: 'full-stack-preview' }],
  head: { ref: 'feature', repo: { id: 5 }, sha: build.head_sha },
};
const label = {
  id: 44,
  event: 'labeled',
  label: { name: 'full-stack-preview' },
  actor: { id: 10 },
  created_at: '2026-12-22T12:14:00Z',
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

it('only accepts the last owner label across pages, removal and reopening', async () => {
  const events = Array.from({ length: 100 }, () => label);
  const read = async (key) => (key.endsWith('page=1') ? events : events.slice(100));
  expect(await ownerLabel('713', pull, read)).toEqual(label);
  const next = [];
  const history = async (key) => (key.endsWith('page=1') ? events : next);
  next.push(
    { event: 'unlabeled', id: 45, label: label.label },
    { ...label, id: 46, actor: { id: 20 } },
  );
  expect(await ownerLabel('713', pull, history)).toBeNull();
  next.push({ ...label, id: 47 }, { event: 'closed', id: 48 }, { event: 'reopened', id: 49 });
  expect(await ownerLabel('713', pull, history)).toBeNull();
  next.push({ ...label, id: 50 });
  expect(await ownerLabel('713', pull, history)).toMatchObject({ id: 50 });
});

it('binds a fork artifact to its latest CI attempt even when GitHub omits pull_requests', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'preview-event-'));
  try {
    const path = join(directory, 'event.json');
    writeFileSync(path, dispatch(build));
    vi.stubEnv('GITHUB_EVENT_PATH', path);
    const ci = {
      ...build,
      path: '.github/workflows/ci-pr.yml',
      display_title: 'PR #713 · game',
      actor: { id: 20 },
      triggering_actor: { id: 20 },
      id: 456,
      created_at: '2026-12-22T12:10:00Z',
      run_number: 6,
      updated_at: '2026-12-22T12:20:00Z',
    };
    const records = {
      'actions/runs/456/attempts/2/jobs?per_page=100': {
        total_count: 1,
        jobs: [{ name: 'ci-gate', conclusion: 'success' }],
      },
      'actions/runs/123': build,
      'actions/runs/456': { ...ci },
      'actions/runs/123/artifacts?per_page=100': {
        total_count: 1,
        artifacts: [{ id: 19, name: 'stack-713-2', expired: false }],
      },
      [`actions/workflows/preview-build.yml/runs?event=pull_request&head_sha=${build.head_sha}&per_page=100`]:
        { total_count: 1, workflow_runs: [build] },
      'pulls/713': pull,
      'issues/713/events?per_page=100&page=1': [label],
      [`actions/workflows/ci-pr.yml/runs?event=pull_request&head_sha=${build.head_sha}&per_page=100`]:
        { total_count: 1, workflow_runs: [ci] },
    };
    const read = async (key) => records[key];
    expect(await review(read, true)).toMatchObject({ pr: '713', ci: '456-2', artifact: '19' });
    vi.stubEnv('PR_NUMBER', '713')
      .stubEnv('PREVIEW_LABEL_ID', '44')
      .stubEnv('CI_REVISION', '456-2')
      .stubEnv('ARTIFACT_ID', '19')
      .stubEnv('BUILD_ID', '123');
    await expect(review(read)).resolves.toMatchObject({ sha: build.head_sha });
    const withLabel = (event) => async (key) => (key.startsWith('issues/') ? [event] : read(key));
    expect(await review(withLabel({ ...label, actor: { id: 20 } }), true)).toBeNull();
    expect(await review(withLabel({ ...label, id: 45 }))).toBeNull();
    expect(
      await review(withLabel({ ...label, created_at: '2026-12-22T12:16:00Z' }), true),
    ).toBeNull();
    ci.actor.id = 30;
    expect(await review(read, true)).toBeNull();
    ci.actor.id = 20;
    ci.triggering_actor.id = 30;
    expect(await review(read)).toBeNull();
    ci.triggering_actor.id = 20;
    ci.display_title = 'PR #714 · other';
    expect(await review(read, true)).toBeNull();
    ci.display_title = 'PR #713 · game';
    writeFileSync(path, dispatch(ci));
    expect(await review(read, true)).toMatchObject({ build: '123', buildAttempt: '2' });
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
    await expect(review(read)).resolves.toBeNull();
    expect(requested(records['pulls/713'])).toBe(true);
    expect(requested({ ...pull, state: 'closed' })).toBe(false);
    expect(requested({ ...pull, labels: [] })).toBe(false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it('uses the labeled push CI artifact without a standalone run and rejects stale or mismatched evidence', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'preview-ci-'));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'event.json');
  const ci = {
    ...build,
    path: '.github/workflows/ci-pr.yml',
    display_title: 'PR #713 · game',
    id: 456,
  };
  writeFileSync(path, dispatch(ci));
  vi.stubEnv('GITHUB_EVENT_PATH', path);
  const artifact = { id: 99, name: 'stack-713-2', expired: false };
  const jobs = [
    { name: 'ci-gate', conclusion: 'success' },
    { name: 'full-stack-build / build', conclusion: 'success' },
    { name: 'fork-preview-build', conclusion: 'failure' },
  ];
  const read = async (key) => {
    if (key === 'actions/runs/456/attempts/2/jobs?per_page=100')
      return { total_count: jobs.length, jobs };
    if (key === 'actions/runs/456') return ci;
    if (key === 'pulls/713') return pull;
    if (key.startsWith('issues/713/events')) return [label];
    if (key.startsWith('actions/workflows/ci-pr.yml/'))
      return { total_count: 1, workflow_runs: [ci] };
    if (key.startsWith('actions/workflows/preview-build.yml/'))
      return { total_count: 0, workflow_runs: [] };
    if (key === 'actions/runs/456/artifacts?per_page=100')
      return { total_count: 2, artifacts: [artifact, { name: 'fork-preview-713-2' }] };
    throw new Error(`Unexpected request ${key}`);
  };
  expect(await review(read, true)).toMatchObject({
    pr: '713',
    ci: '456-2',
    build: '456',
    artifact: '99',
  });
  ci.conclusion = 'failure';
  expect(await review(read, true)).toMatchObject({ artifact: '99' });
  jobs[1].conclusion = 'failure';
  expect(await review(read, true)).toBeNull();
  jobs[1].conclusion = 'success';
  artifact.name = 'stack-714-2';
  await expect(review(read, true)).rejects.toThrow('does not match artifact');
  artifact.name = 'stack-713-1';
  await expect(review(read, true)).rejects.toThrow('current preview artifact');
  const noLabel = vi.fn(async (key) => (key === 'actions/runs/456' ? ci : { ...pull, labels: [] }));
  expect(await review(noLabel, true)).toBeNull();
  expect(noLabel).toHaveBeenCalledTimes(2);
  ci.run_attempt++;
  expect(await review(read, true)).toBeNull();
});

it('rejects missing and legacy origin resolvers before provisioning', () => {
  const dir = mkdtempSync(join(tmpdir(), 'preview-resolver-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'resolver.ts');
  expect(() => requireNativeResolver(dir)).toThrow('Sync the PR');
  writeFileSync(path, 'const match = /wwgj-pr-/.exec(location.origin);');
  expect(() => requireNativeResolver(dir)).toThrow('Sync the PR');
  copyFileSync('packages/web/src/config/api.ts', path);
  expect(() => requireNativeResolver(dir)).not.toThrow();
});

it('stops after revocation during seeding or API upload', async () => {
  const api = vi.fn();
  const site = vi.fn();
  const check = vi.fn().mockResolvedValue(false);
  expect(await uploadPair(check, api, site)).toBe(false);
  expect(api).not.toHaveBeenCalled();
  check.mockResolvedValueOnce(true);
  expect(await uploadPair(check, api, site)).toBe(false);
  expect(api).toHaveBeenCalledOnce();
  expect(site).not.toHaveBeenCalled();
});

it('never infers ownership from database names alone', async () => {
  const api = async () => [{ name: 'werewolf-db' }, { name, uuid: randomUUID() }];
  await expect(openRegistry(api)).rejects.toThrow('without their registry');
  expect(() => workerConfig('werewolf-api', 'id')).toThrow('Not a preview');
  const native = 'wwgj-pv-713-1234-1';
  const config = workerConfig(native, 'id');
  expect(config.previews.r2_buckets.map((bucket) => bucket.bucket_name)).toEqual([native, native]);
  expect(config.previews.d1_databases[0].database_name).toBe(native);
  expect(config.no_bundle).toBe(true);
  expect(retirementPaths(native, '713')).toEqual([
    `workers/workers/wwgj-sandbox-web/previews/${native}`,
    `workers/workers/wwgj-sandbox/previews/${native}`,
  ]);
  expect(retirementPaths(name, '713')).toContain(`workers/scripts/${name}?force=true`);
  expect(() => retirementPaths(native, '714')).toThrow('Invalid retirement');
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
  const deploy = async (revision, check = async () => true) =>
    publish(
      await openRegistry(api, '713'),
      { name: revision, pr: '713', sha: build.head_sha },
      async (stack) => `https://${stack.name}-web.example.workers.dev`,
      check,
    );
  const sweep = async (current = pull, show = vi.fn()) =>
    reconcile(
      await openRegistry(api),
      remove,
      async (key) => (key.startsWith('issues/') ? [label] : current),
      show,
    );
  return { deploy, sweep, remove, databases, api };
}

it('reuses the live revision on duplicate dispatch without replacing its data', async () => {
  const { deploy, databases } = fixture();
  const url = await deploy(name);
  const uuid = databases.get(name);
  expect(await deploy(name)).toBe(url);
  expect(databases.get(name)).toBe(uuid);
});

it('does not activate a candidate superseded during installation', async () => {
  const { deploy, sweep, api } = fixture();
  await deploy(name);
  expect(await deploy('wwgj-pr-713-1235-1', async () => null)).toBeNull();
  await sweep();
  expect((await openRegistry(api)).stacks.map((stack) => stack.name)).toEqual([name]);
});

it('preserves live data on unreadable history but retires after unauthorized relabeling', async () => {
  const { api, deploy, remove } = fixture();
  await deploy(name);
  const sweep = (events) =>
    openRegistry(api).then((registry) =>
      reconcile(
        registry,
        remove,
        async (key) => (key.startsWith('issues/') ? events : pull),
        vi.fn(),
      ),
    );
  await expect(sweep([])).rejects.toThrow('reconciliation');
  expect(remove).not.toHaveBeenCalled();
  await sweep([{ ...label, actor: { id: 30 } }]);
  expect(remove).toHaveBeenCalledTimes(1);
});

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
