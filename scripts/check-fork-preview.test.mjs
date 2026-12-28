import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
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
  jobs = ['ci-gate', 'fork-preview-build'].map((name) => ({ name, conclusion: 'success' })),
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
          repos/owner/game/actions/runs/123/attempts/3/jobs\\?per_page=100) echo "$JOBS" ;;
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
        JOBS: JSON.stringify({ jobs, total_count: jobs.length }),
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
  const runs = [{ ...successfulRun, conclusion: 'failure' }];
  expect(checkPreview({ runs }).status).toBe(0);
  expect(
    checkPreview({ runs, jobs: [{ name: 'fork-preview-build', conclusion: 'success' }] }).status,
  ).toBe(1);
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

describe('automatic preview authorization for a trusted fork', () => {
  const run = (id) => [{ ...successfulRun, actor: { id } }];
  const trusted = { trusted: [20], runs: run(20) };
  const approved = { PR_NUMBER: '713', ARTIFACT_ID: '456', PREVIEW_AUTOMATIC: 'true' };

  it.each([
    ['the listed author initiated CI', trusted, true],
    ['the repository owner initiated CI', { ...trusted, runs: run(10) }, true],
    ['a third party initiated CI', { ...trusted, runs: run(30) }, false],
    ['the PR author is not listed', { ...trusted, author: 30 }, false],
    ['the fork belongs to someone else', { ...trusted, forkOwner: 30 }, false],
  ])('%s', (_scenario, request, automatic) => {
    expect(checkPreview(request).stdout).toContain(`automatic=${automatic}`);
  });

  it('rejects string IDs in the trust list', () => {
    const invalid = checkPreview({ ...trusted, trusted: ['20'] });
    expect(invalid.status).not.toBe(0);
    expect(invalid.stderr).toContain('TRUSTED_FORK_USER_IDS must be a JSON array');
  });

  it('accepts publication when the approved author remains trusted', () => {
    expect(checkPreview({ ...trusted, approved }).status).toBe(0);
  });

  it('rejects publication when trust was revoked after approval', () => {
    expect(checkPreview({ ...trusted, approved, trusted: [] }).stderr).toContain('trust changed');
  });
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
  expect(workflow.on.workflow_dispatch.inputs.operation.options).toEqual([
    'fork',
    'stack',
    'cleanup',
  ]);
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
    'run-id': '${{ inputs.run_id }}',
    'artifact-ids': '${{ needs.identify.outputs.artifact_id }}',
    'digest-mismatch': 'error',
  });
});

it('isolates preview dispatches without forwarding deployment tokens or relaxing CI', () => {
  const load = (name) => parse(readFileSync(`.github/workflows/${name}.yml`, 'utf8'));
  const router = load('fork-preview');
  const publish = router.jobs['publish-stack'];
  expect(publish.environment.name).toBe('full-stack-owner');
  expect(publish.env.PREVIEW_LABEL_ID).toBe('${{ needs.full-stack.outputs.label_id }}');
  expect(publish.needs).toEqual(['full-stack', 'preflight']);
  expect(router.jobs.cleanup.needs).toBe('publish-stack');
  expect(Object.keys(router.on)).toEqual(['workflow_dispatch']);
  const build = load('preview-build');
  expect(build.on.pull_request.types).toEqual(['labeled']);
  expect(build.on).toHaveProperty('workflow_call');
  expect(build.permissions).toEqual({ contents: 'read' });
  expect(build.jobs.build.if).not.toMatch(/closed|unlabeled/);
  expect(router.jobs.cleanup.if).toContain("inputs.operation == 'cleanup'");
  expect(Object.keys(load('cleanup-caches').on)).toEqual(['workflow_dispatch']);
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
    expect(job.if).toContain("github.event_name == 'workflow_dispatch'");
    expect(job.if).toContain("github.ref == 'refs/heads/main'");
  }
  expect(router.jobs.identify.if).toContain("inputs.operation == 'fork'");
  expect(router.jobs['full-stack'].if).not.toContain("'fork'");
  expect(router.jobs['full-stack'].if).toContain("inputs.operation == 'stack'");
  expect(router.jobs.identify.if).not.toContain("'stack'");
  const pr = load('ci-pr');
  expect(pr.jobs['fork-preview-build'].if).toBe(
    "github.event_name == 'pull_request' && github.event.pull_request.draft == false && github.event.pull_request.head.repo.id != github.event.pull_request.base.repo.id",
  );
  const labeledBuild =
    "(github.event.action == 'synchronize' || github.event.action == 'ready_for_review') && contains(github.event.pull_request.labels.*.name, 'full-stack-preview')";
  expect(pr.jobs['full-stack-build']).toEqual({
    if: labeledBuild,
    uses: './.github/workflows/preview-build.yml',
    permissions: { contents: 'read' },
  });
  expect(load('ci')['run-name']).toBeUndefined();
  expect(pr['run-name']).toContain('github.event.number');
  expect(build.jobs.build.if).toBe(
    `(github.event.action == 'labeled' && github.event.label.name == 'full-stack-preview') || (${labeledBuild})`,
  );
  expect(load('ci').on).toEqual({
    push: { branches: ['main'] },
    workflow_dispatch: {
      inputs: { recovery_sha: expect.objectContaining({ type: 'string', required: false }) },
    },
  });
  expect(router['run-name']).toContain('inputs.pr');
});

it('deletes only matching closed PR cache IDs and propagates API errors', () => {
  const workflow = parse(readFileSync('.github/workflows/cleanup-caches.yml', 'utf8'));
  const script = workflow.jobs.cleanup.steps[0].run;
  const shim = `gh() {
    case "$2" in
      --paginate) printf '%s' "$ENTRIES" ;;
      */pulls/713) echo "$STATE" ;;
      --method) echo "$3 $4"; return "$RESULT" ;;
      *) return 7 ;;
    esac
  }`;
  const run = (ref, state, result = 0) =>
    spawnSync('bash', ['-c', shim + '\n' + script], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        PR: '713',
        GITHUB_REPOSITORY: 'fixture/repo',
        ENTRIES: JSON.stringify([{ actions_caches: [{ id: 321, ref }] }]),
        STATE: state,
        RESULT: String(result),
      },
    });
  const ref = 'refs/pull/713/merge';
  const wrong = run('refs/heads/main', 'closed');
  expect(wrong.status).not.toBe(0);
  expect(wrong.stdout).not.toContain('DELETE');
  expect(run(ref, 'open').stdout).not.toContain('DELETE');
  expect(run(ref, 'closed').stdout).toContain('DELETE repos/fixture/repo/actions/caches/321');
  expect(run(ref, 'closed', 5).status).toBe(5);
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
