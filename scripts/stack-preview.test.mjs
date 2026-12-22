import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import { checkCapacity, inventory, stage, workerConfig } from './stack-cloud.mjs';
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
};
const pull = {
  state: 'open',
  base: { ref: 'main' },
  labels: [{ name: 'full-stack-preview' }],
  head: { ref: 'feature', repo: { id: 5 }, sha: build.head_sha },
};

afterEach(() => vi.unstubAllEnvs());

it('binds a fork artifact to its latest CI attempt even when GitHub omits pull_requests', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'preview-event-'));
  try {
    const path = join(directory, 'event.json');
    writeFileSync(path, JSON.stringify({ workflow_run: build }));
    vi.stubEnv('GITHUB_EVENT_PATH', path);
    const records = {
      'actions/runs/123/artifacts?per_page=100': {
        total_count: 1,
        artifacts: [{ id: 19, name: 'stack-713-2', expired: false }],
      },
      'actions/runs/123': build,
      'pulls/713': pull,
      [`actions/workflows/ci.yml/runs?event=pull_request&head_sha=${build.head_sha}&per_page=100`]:
        { workflow_runs: [{ ...build, id: 456, run_number: 6 }] },
    };
    const read = async (key) => records[key];
    expect(await review(read, true)).toMatchObject({ pr: '713', ci: '456-2', artifact: '19' });
    vi.stubEnv('PR_NUMBER', '713').stubEnv('CI_REVISION', '456-2').stubEnv('ARTIFACT_ID', '19');
    await expect(review(read)).resolves.toMatchObject({ sha: build.head_sha });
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

it('excludes production and refuses lookalikes without matching Actions registration', async () => {
  const api = async () => [{ name: 'werewolf-db' }, { name, uuid: 'a'.repeat(36) }];
  const run = {
    path: '.github/workflows/full-stack-preview.yml',
    event: 'workflow_run',
    display_title: build.display_title,
    run_attempt: 1,
  };
  const state = await inventory(async () => run, api);
  expect(state.stacks.map((stack) => stack.name)).toEqual([name]);
  await expect(inventory(async () => ({ ...run, event: 'push' }), api)).rejects.toThrow(
    'Unverified',
  );
  expect(() => workerConfig('werewolf-api', 'id')).toThrow('Not a preview');
  const config = workerConfig(name, 'id');
  expect(config.r2_buckets.map((bucket) => bucket.bucket_name)).toEqual([name, name]);
  expect(config.d1_databases[0].database_name).toBe(name);
  expect(config).not.toHaveProperty('routes');
  expect(config).not.toHaveProperty('triggers');
});

it('allows staging a replacement but never exceeds the PR or free D1 limit', () => {
  const state = { total: 9, stacks: ['1', '2', '3'].map((pr) => ({ pr })) };
  checkCapacity(state, '2');
  expect(() => checkCapacity(state, '4')).toThrow('capacity');
  expect(() => checkCapacity({ ...state, total: 10 }, '1')).toThrow('capacity');
});

it('discards only the candidate after failed verification and reconciles ambiguous publication later', async () => {
  const discard = vi.fn();
  const publish = vi.fn();
  const fail = async () => {
    throw new Error('stale');
  };
  await expect(stage(name, async () => 'url', fail, publish, discard)).rejects.toThrow('stale');
  expect(discard).toHaveBeenCalledWith(name);
  expect(publish).not.toHaveBeenCalled();
  await expect(
    stage(
      name,
      async () => 'url',
      async () => {},
      fail,
      discard,
    ),
  ).rejects.toThrow('stale');
  expect(discard).toHaveBeenCalledTimes(1);
});
