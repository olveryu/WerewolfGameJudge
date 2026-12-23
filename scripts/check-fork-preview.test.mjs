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

const preview = { name: 'fork-preview-713-3', id: 456, expired: false };

function checkPreview({
  reviewers = ['owner'],
  head = sha,
  repoId = 2,
  author = 20,
  forkOwner = 20,
  trusted = [],
  labels = [],
  runs = [successfulRun],
  artifacts = [preview],
  approved = {},
} = {}) {
  return spawnSync(
    'bash',
    [
      '-c',
      `gh() {
        if [[ "$2" == --paginate ]]; then shift; fi
        case "$2" in
          repos/owner/game/environments/fork-preview) echo "$ENVIRONMENT" ;;
          repos/owner/game/actions/runs/123/artifacts\\?per_page=100) echo "$ARTIFACTS" ;;
          repos/owner/game/pulls/713) echo "$PR" ;;
          repos/owner/game/actions/workflows/ci-pr.yml/runs\\?event=pull_request\\&head_sha="$APPROVED_SHA") echo "$RUNS" ;;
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
        CI_RUN_ID: '123',
        CI_ATTEMPT: '3',
        TRUSTED_FORK_USER_IDS: JSON.stringify(trusted),
        ENVIRONMENT: JSON.stringify({
          protection_rules: [
            {
              type: 'required_reviewers',
              reviewers: reviewers.map((login) => ({ type: 'User', reviewer: { login } })),
            },
          ],
        }),
        ARTIFACTS: JSON.stringify({ artifacts }),
        ...approved,
        APPROVED_SHA: sha,
        PR: JSON.stringify({
          labels,
          state: 'open',
          user: { id: author },
          base: { ref: 'main', repo: { id: 1, owner: { id: 10 } } },
          head: { ref: 'feature', sha: head, repo: { id: repoId, owner: { id: forkOwner } } },
        }),
        RUNS: JSON.stringify({ workflow_runs: runs }),
      },
    },
  );
}

it('requires an environment protected by the owner alone', () => {
  expect(checkPreview().status).toBe(0);
  expect(checkPreview({ reviewers: [] }).status).toBe(1);
  expect(checkPreview({ reviewers: ['owner', 'other'] }).status).toBe(1);
});

it('rejects expired, ambiguous, replaced and superseded artifacts', () => {
  expect(checkPreview({ artifacts: [{ ...preview, expired: true }] }).status).toBe(1);
  expect(
    checkPreview({ artifacts: [preview, { ...preview, name: 'fork-preview-714-3' }] }).status,
  ).toBe(1);
  expect(checkPreview({ approved: { PR_NUMBER: '713', ARTIFACT_ID: '789' } }).status).toBe(1);
  expect(checkPreview({ runs: [{ ...successfulRun, run_attempt: 4 }] }).status).toBe(1);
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
  expect(checkPreview({ runs }).stdout).toBe('pr=713\nartifact_id=456\nautomatic=false\n');
});

it('only automates a listed author’s own fork when CI was initiated by that author or the owner', () => {
  const run = (id) => [{ ...successfulRun, actor: { id } }];
  const trusted = { trusted: [20], runs: run(20) };
  expect(checkPreview(trusted).stdout).toContain('automatic=true');
  expect(checkPreview({ ...trusted, runs: run(10) }).stdout).toContain('automatic=true');
  expect(checkPreview({ ...trusted, runs: run(30) }).stdout).toContain('automatic=false');
  expect(checkPreview({ ...trusted, author: 30 }).stdout).toContain('automatic=false');
  expect(checkPreview({ ...trusted, forkOwner: 30 }).stdout).toContain('automatic=false');
  const invalid = checkPreview({ ...trusted, trusted: ['20'] });
  expect(invalid.status).not.toBe(0);
  expect(invalid.stderr).toContain('TRUSTED_FORK_USER_IDS must be a JSON array');
  const approved = { PR_NUMBER: '713', ARTIFACT_ID: '456', PREVIEW_AUTOMATIC: 'true' };
  expect(checkPreview({ ...trusted, approved }).status).toBe(0);
  expect(checkPreview({ ...trusted, approved, trusted: [] }).stderr).toContain('trust changed');
});

it('keeps Pages independent of full-stack approval at identification and publication', () => {
  const request = {
    labels: [{ name: 'full-stack-preview' }],
    runs: [{ ...successfulRun, actor: { id: 20 } }],
  };
  expect(checkPreview(request).stdout).toContain('automatic=false');
  const trusted = { ...request, trusted: [20] };
  expect(checkPreview(trusted).stdout).toContain('automatic=true');
  const approved = { PR_NUMBER: '713', ARTIFACT_ID: '456', PREVIEW_AUTOMATIC: 'true' };
  expect(checkPreview({ ...trusted, approved }).status).toBe(0);
});

it('keeps the approved deployment on main and downloads only the verified CI artifact', () => {
  const workflow = parse(readFileSync('.github/workflows/fork-preview.yml', 'utf8'));
  const steps = workflow.jobs.publish.steps;
  expect(workflow.on.workflow_run).toEqual({
    workflows: ['CI · PR', 'Internal · Preview Build'],
    types: ['completed'],
  });
  expect(workflow.jobs.publish.needs).toBe('identify');
  expect(workflow.jobs.publish.environment.name).toContain(
    "needs.identify.outputs.automatic == 'true' && 'fork-preview-trusted' || 'fork-preview'",
  );
  for (const job of Object.values(workflow.jobs)) {
    expect(
      job.steps
        .filter((step) => step.uses?.startsWith('actions/checkout@'))
        .map((step) => step.with),
    ).toEqual([{ 'persist-credentials': false }]);
  }
  expect(
    steps.find((step) => step.uses?.startsWith('actions/download-artifact@')).with,
  ).toMatchObject({
    'run-id': '${{ github.event.workflow_run.id }}',
    'artifact-ids': '${{ needs.identify.outputs.artifact_id }}',
    'digest-mismatch': 'error',
  });
});

it('routes both previews through one run without forwarding deployment tokens or relaxing CI', () => {
  const load = (name) => parse(readFileSync(`.github/workflows/${name}.yml`, 'utf8'));
  const router = load('fork-preview');
  const publish = router.jobs['publish-stack'];
  expect(publish.environment.name).toBe('full-stack-owner');
  expect(publish.env.PREVIEW_LABEL_ID).toBe('${{ needs.full-stack.outputs.label_id }}');
  expect(publish.needs).toEqual(['full-stack', 'preflight']);
  expect(router.jobs.cleanup.needs).toBe('publish-stack');
  expect(Object.keys(router.on).sort()).toEqual(['schedule', 'workflow_run']);
  const build = load('preview-build');
  expect(build.on.pull_request.types).toEqual(['labeled', 'synchronize', 'unlabeled', 'closed']);
  expect(build.permissions).toEqual({ contents: 'read' });
  expect(build.jobs.reconcile.steps).toHaveLength(1);
  expect(build.jobs.reconcile.steps[0].uses).toBeUndefined();
  expect(build.jobs.build.if).not.toMatch(/closed|unlabeled/);
  expect(router.jobs.cleanup.if).toContain('Reconcile full-stack PR #');
  expect(router.jobs.cleanup.if).toContain("github.event_name == 'schedule'");
  for (const job of Object.values(router.jobs)) expect(job.permissions?.actions).not.toBe('write');
  for (const step of publish.steps.slice(2)) expect(step.if).toBe("steps.current.outputs.pr != ''");
  for (const job of [router.jobs.preflight, router.jobs.cleanup]) {
    expect(job.environment).toBe('full-stack-cleanup');
    expect(job.steps.at(-1).env.CLOUDFLARE_API_TOKEN).toBe(
      '${{ secrets.CLOUDFLARE_CLEANUP_API_TOKEN }}',
    );
  }
  expect(publish.steps.at(-1).env.CLOUDFLARE_API_TOKEN).toBe(
    '${{ secrets.CLOUDFLARE_PREVIEW_API_TOKEN }}',
  );
  for (const job of [router.jobs.identify, router.jobs['full-stack']]) {
    expect(job.if).toContain("github.event_name == 'workflow_run'");
    expect(job.if).toContain("github.event.workflow_run.path == '.github/workflows/ci-pr.yml'");
    expect(job.if).not.toMatch(/workflow_run\.(name|display_title)\b/);
    expect(job.if).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(job.if).toContain("github.event.workflow_run.event == 'pull_request'");
  }
  expect(router.jobs['full-stack'].if).toContain(
    "github.event.workflow_run.path == '.github/workflows/preview-build.yml'",
  );
  expect(router.jobs.identify.if).not.toContain('preview-build.yml');
  const pr = load('ci-pr');
  expect(pr['run-name']).toContain('github.event.number');
  expect(pr.on).toEqual({ pull_request: { branches: ['main'] } });
  expect(load('ci').on).toEqual({ push: { branches: ['main'] }, workflow_dispatch: null });
  expect(router.on.workflow_run.workflows).toEqual([pr.name, load('preview-build').name]);
  expect(router.on.workflow_run.workflows).not.toContain(load('ci').name);
  expect(router['run-name']).toContain('github.event.workflow_run.display_title');
  expect(router['run-name']).not.toContain('head_sha');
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
