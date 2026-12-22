import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expect, it } from 'vitest';
import { parse } from 'yaml';

const sha = 'a'.repeat(40);
const successfulRun = {
  id: 123,
  event: 'pull_request',
  head_sha: sha,
  run_attempt: 3,
  head_repository: { id: 2 },
  head_branch: 'feature',
  run_number: 1,
  conclusion: 'success',
};

function checkPreview({ actor = 'owner', head = sha, repoId = 2, runs = [successfulRun] } = {}) {
  return spawnSync(
    'bash',
    [
      '-c',
      `gh() {
        case "$2" in
          repos/owner/game/pulls/713) echo "$PR" ;;
          repos/owner/game/actions/workflows/ci.yml/runs\\?event=pull_request\\&head_sha="$APPROVED_SHA") echo "$RUNS" ;;
          *) return 1 ;;
        esac
      }
      source scripts/check-fork-preview.sh`,
    ],
    {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GITHUB_REPOSITORY: 'owner/game',
        GITHUB_REPOSITORY_OWNER: 'owner',
        GITHUB_ACTOR: actor,
        PREVIEW_MAINTAINERS: 'alice,bob',
        PR_NUMBER: '713',
        APPROVED_SHA: sha,
        PR: JSON.stringify({
          state: 'open',
          base: { ref: 'main', repo: { id: 1 } },
          head: { ref: 'feature', sha: head, repo: { id: repoId } },
        }),
        RUNS: JSON.stringify({ workflow_runs: runs }),
      },
    },
  );
}

it('accepts the owner or an explicitly listed maintainer, not a partial login', () => {
  expect(checkPreview().status).toBe(0);
  expect(checkPreview({ actor: 'bob' }).status).toBe(0);
  expect(checkPreview({ actor: 'bo' }).stderr).toContain('listed preview maintainer');
});

it('rejects a changed fork head and same-repository branches', () => {
  expect(checkPreview({ head: 'b'.repeat(40) }).stderr).toContain('reviewed head SHA');
  expect(checkPreview({ repoId: 1 }).stderr).toContain('open fork PR');
});

it('requires the latest matching CI run to have passed', () => {
  const pending = { ...successfulRun, run_number: 2, conclusion: null };
  expect(checkPreview({ runs: [pending, successfulRun] }).stderr).toContain('must have succeeded');
  expect(checkPreview({ runs: [{ ...successfulRun, head_branch: 'other' }] }).status).toBe(1);
});

it('selects the exact fork run and attempt even when GitHub omits the PR association', () => {
  const other = { ...successfulRun, id: 999, run_number: 4 };
  const runs = [
    { ...other, head_sha: 'b'.repeat(40) },
    { ...other, head_repository: { id: 3 } },
    { ...other, event: 'push' },
    { ...successfulRun, pull_requests: [] },
  ];
  expect(checkPreview({ runs }).stdout).toBe('run_id=123\nartifact=fork-preview-713-3\n');
});

it('keeps the approved deployment on main and downloads only the verified CI artifact', () => {
  const workflow = parse(readFileSync('.github/workflows/fork-preview.yml', 'utf8'));
  const steps = Object.values(workflow.jobs).flatMap((job) => job.steps);
  const checkouts = steps.filter((step) => step.uses?.startsWith('actions/checkout@'));
  expect(checkouts.map((step) => step.with)).toEqual([{ 'persist-credentials': false }]);
  expect(
    steps.find((step) => step.uses?.startsWith('actions/download-artifact@')).with,
  ).toMatchObject({
    'run-id': '${{ steps.approval.outputs.run_id }}',
    name: '${{ steps.approval.outputs.artifact }}',
    'digest-mismatch': 'error',
  });
});

it('rejects server code and links, and ships only trusted Pages policies', ({ onTestFinished }) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'fork-preview-'));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  const preview = path.join(cwd, 'preview');
  mkdirSync(preview);
  mkdirSync(path.join(cwd, 'packages/web/public'), { recursive: true });
  for (const policy of ['_headers', '_redirects', '_routes.json']) {
    writeFileSync(path.join(cwd, 'packages/web/public', policy), 'trusted');
    writeFileSync(path.join(preview, policy), 'untrusted');
  }
  const prepare = () =>
    spawnSync('bash', [path.resolve('scripts/prepare-fork-preview.sh'), preview], {
      cwd,
      encoding: 'utf8',
    });
  expect(prepare().stdout).toContain('no index.html');
  writeFileSync(path.join(preview, 'index.html'), 'preview');
  const worker = path.join(preview, '_worker.js');
  mkdirSync(worker);
  expect(prepare().status).toBe(1);
  rmSync(worker, { recursive: true });
  const link = path.join(preview, 'link');
  symlinkSync('index.html', link);
  expect(prepare().status).toBe(1);
  rmSync(link);
  expect(prepare().status).toBe(0);
  expect(readFileSync(path.join(cwd, 'dist/_headers'), 'utf8')).toBe('trusted');
});
