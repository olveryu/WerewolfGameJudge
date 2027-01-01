/**
 * CI deployment gates and coverage of the explicit Playwright shard matrix.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { parse } from 'yaml';
import { z } from 'zod';

import { layoutSizes, mobileCoverage } from '../e2e/helpers/mobileCoverage';
import rootConfig from '../vitest.config';
import { rootPartition } from '../vitest.partition.config';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const E2E_SPEC_DIR = path.join(ROOT_DIR, 'e2e/specs');
const WORKFLOW_DIR = path.join(ROOT_DIR, '.github/workflows');
const CI_WORKFLOW_PATH = path.join(WORKFLOW_DIR, 'ci.yml');
const CI_WORKFLOW_FILE = path.relative(ROOT_DIR, CI_WORKFLOW_PATH);
const permissionsSchema = z.union([
  z.enum(['read-all', 'write-all']),
  z.record(z.string(), z.enum(['read', 'write', 'none'])),
]);
const workflowSchema = z.object({
  on: z.object({ push: z.unknown() }),
  permissions: permissionsSchema,
  jobs: z.record(
    z.string(),
    z.object({
      needs: z.union([z.string(), z.array(z.string())]).optional(),
      if: z.string().optional(),
      permissions: permissionsSchema.optional(),
      concurrency: z.unknown().optional(),
      strategy: z.unknown().optional(),
      steps: z
        .array(
          z.object({
            id: z.string().optional(),
            if: z.string().optional(),
            run: z.string().optional(),
            env: z.record(z.string(), z.unknown()).optional(),
            uses: z.string().optional(),
            with: z.record(z.string(), z.unknown()).optional(),
            'continue-on-error': z.boolean().optional(),
          }),
        )
        .optional(),
    }),
  ),
});

/** `jobs[name]`; a missing job throws with the workflow file and job name. */
function requireJob<Job>(jobs: Readonly<Record<string, Job>>, name: string, file: string): Job {
  const job = jobs[name];
  if (job === undefined) throw new Error(`${file} has no job ${name}`);
  return job;
}

/** Steps of a job that runs steps itself; a job without steps throws with its label. */
function requireSteps<Step>(job: { steps?: Step[] | undefined }, label: string): Step[] {
  if (job.steps === undefined) throw new Error(`${label} has no steps`);
  return job.steps;
}

/** A string literal in a workflow expression: single-quoted, `''` escapes a quote. */
const EXPRESSION_STRING_LITERAL = /'(?:[^']|'')*'/g;
// Function names are case-insensitive and may be followed by whitespace before `(`
// (actions/runner: ExpressionConstants.cs function table, LexicalAnalyzer.cs).
/** A call to a status function; a condition with one no longer gets the implicit `success() &&`. */
const STATUS_FUNCTION_CALL = /\b(?:always|cancelled|success|failure)\s*\(/i;
/**
 * Conjuncts that are false once the run is cancelled. `!cancelled()` holds for jobs and steps.
 * For steps the runner also evaluates `success()` and `failure()` as equality tests against the
 * job status, which is `Cancelled` then (actions/runner: SuccessFunction.cs, FailureFunction.cs);
 * job conditions are evaluated by the service, so they accept only `!cancelled()`.
 */
const CANCELLATION_GUARDS = {
  job: /^!\s*cancelled\s*\(\s*\)$/i,
  step: /^(?:!\s*cancelled|success|failure)\s*\(\s*\)$/i,
} as const;

/** A whole-condition `${{ … }}` wrapper; a condition that mixes text and `${{ }}` keeps it. */
const EXPRESSION_WRAPPER = /^\$\{\{((?:(?!\$\{\{|\}\}).)*)\}\}$/s;

/** `code` without parentheses that enclose all of it, e.g. `((a && b))` → `a && b`. */
function withoutEnclosingParentheses(code: string): string {
  let inner = code.trim();
  while (inner.startsWith('(') && closingBracketIndex(inner, 0) === inner.length - 1) {
    inner = inner.slice(1, -1).trim();
  }
  return inner;
}

/** How a character changes the bracket depth of an expression: `(`/`[` open, `)`/`]` close. */
function bracketDepthChange(char: string | undefined): number {
  if (char === '(' || char === '[') return 1;
  if (char === ')' || char === ']') return -1;
  return 0;
}

/** Index of the bracket that closes the one at `open`, or -1 when it is never closed. */
function closingBracketIndex(code: string, open: number): number {
  let depth = 0;
  for (let index = open; index < code.length; index += 1) {
    depth += bracketDepthChange(code[index]);
    if (depth === 0) return index;
  }
  return -1;
}

/**
 * Operands of the top-level `&&` of an expression whose string literals are blanked, and
 * whether it has a top-level `||`; `undefined` when its brackets do not balance.
 */
function topLevelConjuncts(
  code: string,
): { conjuncts: string[]; hasTopLevelOr: boolean } | undefined {
  const conjuncts: string[] = [];
  let hasTopLevelOr = false;
  let depth = 0;
  let start = 0;
  for (let index = 0; index < code.length; index += 1) {
    depth += bracketDepthChange(code[index]);
    if (depth < 0) return undefined;
    const operator = code.slice(index, index + 2);
    if (depth === 0 && (operator === '&&' || operator === '||')) {
      if (operator === '||') hasTopLevelOr = true;
      conjuncts.push(code.slice(start, index));
      start = index + 2;
      index += 1;
    }
  }
  if (depth !== 0) return undefined;
  conjuncts.push(code.slice(start));
  return { conjuncts: conjuncts.map(withoutEnclosingParentheses), hasTopLevelOr };
}

/**
 * Whether a job or step condition can run after the run is cancelled. A condition without a
 * status function keeps the implicit `success() &&` and cannot. A condition with one cannot only
 * when, after string literals are blanked and an enclosing `${{ }}` and parentheses are removed,
 * it has no top-level `||`, exactly one top-level `&&` operand is a cancellation guard
 * (`!cancelled()`; for steps also `success()` or `failure()`), and no other operand calls a status
 * function.
 *
 * This is a structural check of the top level, not an expression evaluator. Everything else
 * that calls a status function fails closed, including equivalent rewrites such as
 * `!(cancelled())`, `cancelled() == false` or a guard inside nested parentheses; such a
 * condition has to be written in the accepted form.
 */
function conditionRunsAfterCancellation(condition: string, level: 'job' | 'step'): boolean {
  const code = condition.replace(EXPRESSION_STRING_LITERAL, "''").trim();
  if (!STATUS_FUNCTION_CALL.test(code)) return false;
  const expression = withoutEnclosingParentheses(EXPRESSION_WRAPPER.exec(code)?.[1] ?? code);
  const split = topLevelConjuncts(expression);
  if (split === undefined || split.hasTopLevelOr) return true;
  const guard = CANCELLATION_GUARDS[level];
  const guards = split.conjuncts.filter((conjunct) => guard.test(conjunct));
  const otherStatusCalls = split.conjuncts.filter(
    (conjunct) => !guard.test(conjunct) && STATUS_FUNCTION_CALL.test(conjunct),
  );
  return guards.length !== 1 || otherStatusCalls.length > 0;
}

/** A string literal, or a run of whitespace outside one. */
const LITERAL_OR_WHITESPACE = new RegExp(`(${EXPRESSION_STRING_LITERAL.source})|\\s+`, 'g');

/**
 * Condition with whitespace outside string literals collapsed, so a multi-line `if: |` compares
 * as one line while `'a  b'` and `'a b'` stay different.
 */
function normalizedCondition(condition: string | undefined): string | undefined {
  return condition
    ?.replace(LITERAL_OR_WHITESPACE, (match, literal: string | undefined) => literal ?? ' ')
    .trim();
}

/** Prerequisites of a job as a list; a job without `needs` has none. */
function jobNeeds(job: { needs?: string | string[] | undefined }): string[] {
  if (job.needs === undefined) return [];
  return typeof job.needs === 'string' ? [job.needs] : job.needs;
}

function getConfiguredE2eSpecs(): string[] {
  const { strategy } = ciJob('e2e');
  const { matrix } = z
    .strictObject({
      'fail-fast': z.literal(false),
      matrix: z.strictObject({
        include: z.array(z.strictObject({ shard: z.string(), specs: z.string() })),
      }),
    })
    .parse(strategy);
  return matrix.include.flatMap(({ specs }) => specs.split(' '));
}

const rawJobsSchema = z.record(z.string(), z.record(z.string(), z.unknown()));
const rawWorkflowSchema = z.object({
  permissions: permissionsSchema.optional(),
  jobs: rawJobsSchema,
});

function readCiFile(file: string) {
  return rawWorkflowSchema
    .extend({
      on: z.record(z.string(), z.unknown()),
      concurrency: z.unknown().optional(),
    })
    .passthrough()
    .parse(parse(fs.readFileSync(path.join(WORKFLOW_DIR, file), 'utf8')));
}

const main = readCiFile('ci.yml');
const pr = readCiFile('ci-pr.yml');
const staticChecks = readCiFile('ci-static.yml');
const tests = readCiFile('ci-tests.yml');
// Check the shared job bodies once; the two entry points are checked separately below.
const ciDocument = {
  ...main,
  jobs: {
    ...main.jobs,
    ...staticChecks.jobs,
    ...tests.jobs,
    'fork-preview-build': requireJob(pr.jobs, 'fork-preview-build', 'ci-pr.yml'),
  },
};
const ciWorkflow = workflowSchema.parse(ciDocument);
const rawCiJobs = rawWorkflowSchema.parse(ciDocument).jobs;
const ciJob = (name: string) => requireJob(ciWorkflow.jobs, name, CI_WORKFLOW_FILE);
const rawCiJob = (name: string) => requireJob(rawCiJobs, name, CI_WORKFLOW_FILE);
const ciSteps = (name: string) => requireSteps(ciJob(name), `${CI_WORKFLOW_FILE} jobs.${name}`);

const LOCAL_REUSABLE_WORKFLOW = /^\.\/\.github\/workflows\/[\w.-]+\.ya?ml$/;

/** Local reusable workflow a job calls through `uses`, or undefined for a job with steps. */
function calledWorkflowPath(label: string, job: Record<string, unknown>): string | undefined {
  const { uses } = z.object({ uses: z.string().optional() }).parse(job);
  if (uses === undefined) return undefined;
  if (!LOCAL_REUSABLE_WORKFLOW.test(uses)) {
    throw new Error(
      `${label} calls ${uses}; only workflows under ./.github/workflows/ can be checked`,
    );
  }
  return uses.slice('./'.length);
}

interface CalledWorkflow {
  /** Repository-relative path, e.g. `.github/workflows/e2e-run.yml`. */
  file: string;
  /** Caller chain, for failure messages. */
  calledBy: string;
  document: unknown;
  workflow: z.infer<typeof rawWorkflowSchema>;
}

/** Every local reusable workflow reached from `jobs`, following nested calls. */
function collectCalledWorkflows(
  jobs: z.infer<typeof rawJobsSchema>,
  calledBy: string,
): CalledWorkflow[] {
  return Object.entries(jobs).flatMap(([name, job]) => {
    const label = `${calledBy} jobs.${name}`;
    const file = calledWorkflowPath(label, job);
    if (file === undefined) return [];
    const document: unknown = parse(fs.readFileSync(path.join(ROOT_DIR, file), 'utf8'));
    const workflow = rawWorkflowSchema.parse(document);
    return [
      { file, calledBy: label, document, workflow },
      ...collectCalledWorkflows(workflow.jobs, file),
    ];
  });
}

/** Mentions of the secrets context other than `secrets.GITHUB_TOKEN`, in any spelling. */
function nonGithubTokenSecretMentions(value: unknown): number {
  const text = JSON.stringify(value);
  return (
    [...text.matchAll(/\bsecrets\b/gi)].length -
    [...text.matchAll(/\bsecrets\.GITHUB_TOKEN\b/g)].length
  );
}

/**
 * Scopes a `permissions` block grants `write`; `write-all` is reported as itself so it never
 * equals a scope list. An absent block grants nothing itself (the inherited grant applies).
 */
function writeScopes(permissions: z.infer<typeof permissionsSchema> | undefined): string[] {
  if (permissions === undefined) return [];
  if (permissions === 'write-all') return ['write-all'];
  if (permissions === 'read-all') return [];
  return Object.entries(permissions)
    .filter(([, access]) => access === 'write')
    .map(([scope]) => scope)
    .sort();
}

describe('CI production deployment gates', () => {
  const { on, permissions, jobs } = ciWorkflow;

  it.each(['deploy-api-worker', 'deploy-miniapp'])(
    '%s depends only on the main workflow gate',
    (deploymentJob) => {
      expect(requireJob(main.jobs, deploymentJob, 'ci.yml').needs).toEqual(['ci-gate']);
    },
  );

  // The complete condition of each job that deploys, publishes or runs after cancellation, so
  // that a rewrite such as an added `|| github.event_name == 'pull_request'` or a negated term
  // fails instead of still containing the expected substring.
  const JOB_CONDITIONS: Readonly<Record<string, string>> = {
    'recover-release':
      "github.event_name == 'workflow_dispatch' && inputs.recovery_sha != '' && github.ref == 'refs/heads/main' && github.repository == 'olveryu/WerewolfGameJudge'",
    'github-release':
      "needs.ci-gate.result == 'success' && needs.static-checks.outputs.release-tag != '' && github.event_name == 'push' && github.ref == 'refs/heads/main' && github.repository == 'olveryu/WerewolfGameJudge'",
    'deploy-api-worker':
      "needs.ci-gate.result == 'success' && (github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && inputs.recovery_sha == '')) && github.ref == 'refs/heads/main'",
    'publish-frontend-assets':
      "(github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && inputs.recovery_sha == '')) && github.ref == 'refs/heads/main'",
    'deploy-frontend':
      "needs.ci-gate.result == 'success' && needs.deploy-api-worker.result == 'success' && needs.publish-frontend-assets.result == 'success' && (github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && inputs.recovery_sha == '')) && github.ref == 'refs/heads/main'",
    'deploy-miniapp':
      "needs.ci-gate.result == 'success' && github.event_name == 'push' && github.ref == 'refs/heads/main'",
    'deploy-e2e-report':
      "!cancelled() && needs.tests.outputs.pages-artifact != '' && github.ref == 'refs/heads/main' && (github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && inputs.recovery_sha == ''))",
    'merge-reports': "${{ !cancelled() && needs.e2e.result != 'skipped' }}",
    'failure-digest':
      "${{ !cancelled() && ((github.event_name == 'pull_request' && github.event.pull_request.draft == false) || github.ref == 'refs/heads/main') }}",
  };

  it.each(Object.entries(JOB_CONDITIONS))(
    '%s runs under exactly its condition',
    (name, condition) => {
      expect(normalizedCondition(ciJob(name).if), `${CI_WORKFLOW_FILE} jobs.${name}.if`).toBe(
        condition,
      );
    },
  );

  it('publishes release assets on main ahead of the gate and deploys that exact build', () => {
    const upload = ciSteps('publish-frontend-assets').find((step) =>
      step.uses?.startsWith('actions/upload-artifact@'),
    );
    const deploySteps = ciSteps('deploy-frontend');
    const download = deploySteps.find((step) =>
      step.uses?.startsWith('actions/download-artifact@'),
    );

    // The condition of both jobs is pinned in JOB_CONDITIONS.
    expect(requireJob(main.jobs, 'publish-frontend-assets', 'ci.yml').needs).toBe('static-checks');
    // Without hidden files the artifact drops dist/.well-known from production.
    expect(upload?.with).toMatchObject({
      name: 'frontend-release-dist',
      path: 'dist/',
      'include-hidden-files': true,
    });
    expect(download?.with).toMatchObject({ name: 'frontend-release-dist', path: 'dist/' });
    expect(deploySteps.map((step) => step.run)).not.toContain('bash scripts/build.sh');
  });

  // Every job is classified, so a job that deploys cannot join the workflow without either
  // holding the main-head gate or naming why it cannot (docs/DEPLOYMENT.md,
  // "Deployment order on main"). An unclassified job fails the classification test below.
  const GATED_DEPLOY_JOBS = [
    'deploy-api-worker',
    'deploy-frontend',
    'deploy-miniapp',
    'deploy-e2e-report',
  ];
  const UNGATED_DEPLOY_JOBS: Readonly<Record<string, string>> = {
    'publish-frontend-assets':
      'stages a commit-versioned package under candidate; deploy-frontend alone promotes latest',
  };
  const NON_DEPLOY_JOBS = [
    'github-release',
    'recover-release',
    'quality',
    'lint',
    'links',
    'actions-lock',
    'test-root',
    'test-web',
    'catalogues',
    'test-api-worker',
    'build-web',
    'fork-preview-build',
    'e2e-visual',
    'e2e',
    'merge-reports',
    'failure-digest',
    'ci-gate',
  ];
  const MAIN_HEAD_GATE = "steps.main-head.outputs.current == 'true'";

  it('classifies every job as a gated deployment, an ungated deployment or not a deployment', () => {
    expect(Object.keys(jobs).sort()).toEqual(
      [
        ...GATED_DEPLOY_JOBS,
        ...Object.keys(UNGATED_DEPLOY_JOBS),
        ...NON_DEPLOY_JOBS,
        'static-checks',
        'tests',
      ].sort(),
    );
  });

  it('pins the complete condition of every deployment job in JOB_CONDITIONS', () => {
    const unpinned = [...GATED_DEPLOY_JOBS, ...Object.keys(UNGATED_DEPLOY_JOBS)].filter(
      (name) => !Object.hasOwn(JOB_CONDITIONS, name),
    );
    expect(unpinned, 'deployment jobs missing from JOB_CONDITIONS').toEqual([]);
  });

  // A job that holds deployment credentials, passes secrets to a reusable workflow or targets
  // an environment is a deployment, so it cannot be classified as one that is not. The only
  // allowed mention of the secrets context is `secrets.GITHUB_TOKEN`: indexing, `toJSON` or
  // any other secret fails, because every other mention is counted against it. A job that
  // calls a local reusable workflow is checked through every job of the called workflow too,
  // since that is where its steps run.
  it.each(NON_DEPLOY_JOBS)(
    '%s reads no secret other than GITHUB_TOKEN and targets no environment',
    (name) => {
      const job = rawCiJob(name);
      const label = `${CI_WORKFLOW_FILE} jobs.${name}`;
      expect(Object.keys(job), label).not.toContain('environment');
      expect(Object.keys(job), label).not.toContain('secrets');
      expect(nonGithubTokenSecretMentions(job), label).toBe(0);
      for (const called of collectCalledWorkflows({ [name]: job }, CI_WORKFLOW_FILE)) {
        const where = `${called.file} (called by ${called.calledBy})`;
        // The whole document: workflow-level env and `on.workflow_call.secrets` reach every job.
        expect(nonGithubTokenSecretMentions(called.document), where).toBe(0);
        expect(writeScopes(called.workflow.permissions), where).toEqual([]);
        for (const [calledName, calledJob] of Object.entries(called.workflow.jobs)) {
          const calledLabel = `${where} jobs.${calledName}`;
          expect(Object.keys(calledJob), calledLabel).not.toContain('environment');
          expect(Object.keys(calledJob), calledLabel).not.toContain('secrets');
          const { permissions: calledPermissions } = z
            .object({ permissions: permissionsSchema.optional() })
            .parse(calledJob);
          expect(writeScopes(calledPermissions), calledLabel).toEqual([]);
        }
      }
    },
  );

  // Workflow-level `env` and other top-level keys reach every job, deployment or not.
  it('mentions no secret other than GITHUB_TOKEN outside its jobs', () => {
    expect(
      nonGithubTokenSecretMentions({
        ...z.record(z.string(), z.unknown()).parse(ciDocument),
        jobs: {},
      }),
    ).toBe(0);
  });

  it.each(Object.keys(rawCiJobs))('%s passes reusable-workflow secrets by name only', (name) => {
    expect(rawCiJob(name).secrets).not.toBe('inherit');
  });

  // GITHUB_TOKEN permissions: the workflow grants no write scope, and each job's effective
  // write scopes (its own block, or the workflow block it inherits) are exactly the ones its
  // steps use (docs/DEPLOYMENT.md, "GitHub Actions Secrets").
  const JOB_WRITE_SCOPES: Readonly<Record<string, readonly string[]>> = {
    'github-release': ['contents'],
    'recover-release': ['contents'],
    tests: ['issues', 'pull-requests'],
    'publish-frontend-assets': ['id-token'],
    'deploy-frontend': ['deployments', 'id-token'],
    'deploy-miniapp': ['deployments'],
    'deploy-e2e-report': ['id-token', 'pages'],
    'failure-digest': ['issues', 'pull-requests'],
  };

  it.each(Object.keys(JOB_WRITE_SCOPES))(
    'JOB_WRITE_SCOPES key %s names a job of ci.yml',
    (name) => {
      expect(Object.keys(jobs), `JOB_WRITE_SCOPES['${name}']`).toContain(name);
    },
  );

  it('isolates recovery from deployments and serializes it with the original push', () => {
    const recovery = rawCiJob('recover-release');
    expect(recovery.permissions).toEqual({ contents: 'write', actions: 'read' });
    expect(recovery.concurrency).toEqual({
      group: 'source-release-${{ inputs.recovery_sha }}',
      queue: 'max',
    });
    expect(rawCiJob('github-release').concurrency).toEqual({
      group: 'source-release-${{ github.sha }}',
      queue: 'max',
    });
    const setup = z.array(z.unknown()).parse(rawCiJob('github-release').steps).slice(0, -1);
    expect(recovery.steps).toEqual([
      ...setup,
      expect.objectContaining({
        run: 'node scripts/release.mjs recover',
        env: { GH_TOKEN: '${{ github.token }}', RECOVERY_SHA: '${{ inputs.recovery_sha }}' },
      }),
    ]);
  });

  it('only publishes the validated tag behind the main gate', () => {
    const release = requireJob(main.jobs, 'github-release', 'ci.yml');
    expect(release.needs).toEqual(['ci-gate', 'static-checks']);
    expect(release.permissions).toEqual({ contents: 'write' });
    expect(rawCiJob('github-release').steps).toContainEqual(
      expect.objectContaining({
        run: 'node scripts/release.mjs publish',
        env: {
          GH_TOKEN: '${{ github.token }}',
          BASE_SHA: '${{ github.event.before }}',
          RELEASE_TAG: '${{ needs.static-checks.outputs.release-tag }}',
        },
      }),
    );
    expect(staticChecks.on.workflow_call).toMatchObject({
      outputs: { 'release-tag': { value: '${{ jobs.quality.outputs.release-tag }}' } },
    });
    expect(rawCiJob('quality').steps).toContainEqual(
      expect.objectContaining({
        id: 'candidate',
        run: 'node scripts/release.mjs check',
        if: "github.event_name == 'pull_request' || github.event_name == 'push'",
      }),
    );
  });

  it('grants only contents: read at the workflow level', () => {
    expect(permissions).toEqual({ contents: 'read' });
  });

  it.each(Object.keys(jobs))('%s holds exactly the write permissions it uses', (name) => {
    // A job without its own block inherits the workflow block; a job absent from
    // JOB_WRITE_SCOPES holds no write scope.
    expect(writeScopes(ciJob(name).permissions ?? permissions)).toEqual(
      JOB_WRITE_SCOPES[name] ?? [],
    );
  });

  it.each([...GATED_DEPLOY_JOBS, ...Object.keys(UNGATED_DEPLOY_JOBS)])(
    '%s fails the run when the job fails',
    (deploymentJob) => {
      expect(Object.keys(rawCiJob(deploymentJob))).not.toContain('continue-on-error');
    },
  );

  // The head of main can only deploy itself through its own run. A path or branch filter on
  // push would leave such a commit without a run while every older run skips its deployment.
  it('runs on every push to main', () => {
    expect(on.push).toEqual({ branches: ['main'] });
  });

  it.each(GATED_DEPLOY_JOBS)(
    '%s deploys one run at a time and only the head of main',
    (deploymentJob) => {
      const job = ciJob(deploymentJob);
      const steps = ciSteps(deploymentJob);
      const gateIndex = steps.findIndex(
        (step) => step.uses === './.github/actions/require-main-head',
      );

      const rawSteps = z
        .object({ steps: z.array(z.record(z.string(), z.unknown())) })
        .parse(rawCiJob(deploymentJob)).steps;

      expect(job.concurrency).toEqual({ group: deploymentJob, queue: 'max' });
      // Exactly these keys: `continue-on-error` or an `if` would let the job continue past a
      // failed main-head read with every deploy step skipped and the job green.
      expect(rawSteps[gateIndex]).toEqual({
        name: 'Require main head',
        id: 'main-head',
        uses: './.github/actions/require-main-head',
      });
      expect(steps.slice(0, gateIndex).map((step) => step.uses)).toEqual([
        expect.stringMatching(/^actions\/checkout@/),
      ]);
      const uploadGate = steps.findIndex((step) => step.id === 'upload-head');
      if (deploymentJob === 'deploy-frontend') {
        expect(uploadGate).toBeGreaterThan(gateIndex);
        expect(rawSteps[uploadGate]).toEqual({
          name: 'Recheck main before Pages upload',
          id: 'upload-head',
          if: MAIN_HEAD_GATE,
          uses: './.github/actions/require-main-head',
        });
        expect(steps[uploadGate + 1]?.uses).toMatch(/^cloudflare\/wrangler-action@/);
      } else expect(uploadGate).toBe(-1);
      for (const [index, step] of steps.entries()) {
        if (index > gateIndex)
          expect(step.if).toBe(
            uploadGate !== -1 && index > uploadGate
              ? `${MAIN_HEAD_GATE} && steps.upload-head.outputs.current == 'true'`
              : MAIN_HEAD_GATE,
          );
      }
    },
  );

  it('reconciles miniapp uploads against full history rather than the last push', () => {
    const steps = ciSteps('deploy-miniapp');
    expect(steps[0]?.with).toEqual({ 'fetch-depth': 0 });
    expect(steps.at(-1)?.run).toBe('node scripts/deploy-miniapp.mjs');
  });

  describe('require-main-head action', () => {
    const actionSchema = z.object({
      outputs: z.strictObject({
        current: z.strictObject({ description: z.string(), value: z.string() }),
      }),
      runs: z.strictObject({
        using: z.literal('composite'),
        steps: z.tuple([z.object({ id: z.string(), shell: z.literal('bash'), run: z.string() })]),
      }),
    });
    const action = actionSchema.parse(
      parse(
        fs.readFileSync(
          path.join(ROOT_DIR, '.github/actions/require-main-head/action.yml'),
          'utf8',
        ),
      ),
    );
    const [compareStep] = action.runs.steps;
    const RUN_SHA = 'a'.repeat(40);
    const GH_MAIN_HEAD_REQUEST = [
      'api',
      'repos/owner/repo/git/ref/heads/main',
      '--jq',
      '.object.sha',
    ];

    const requiredPath = process.env.PATH;
    if (requiredPath === undefined)
      throw new Error('PATH is unset; the gate step resolves its tools through PATH');

    function runGate(mainHead: string): { status: number; output: string } {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'require-main-head-'));
      try {
        const ghStub = path.join(dir, 'gh');
        // Answers only the exact request for this repository's main ref; any other call fails.
        fs.writeFileSync(
          ghStub,
          [
            '#!/usr/bin/env bash',
            `expected=(${GH_MAIN_HEAD_REQUEST.join(' ')})`,
            'if [ "$#" -ne "${#expected[@]}" ]; then echo "gh stub: unexpected call: $*" >&2; exit 2; fi',
            'for i in "${!expected[@]}"; do',
            '  if [ "${@:i+1:1}" != "${expected[i]}" ]; then echo "gh stub: unexpected call: $*" >&2; exit 2; fi',
            'done',
            `printf '%s\\n' '${mainHead}'`,
            '',
          ].join('\n'),
          { mode: 0o755 },
        );
        const outputFile = path.join(dir, 'output');
        fs.writeFileSync(outputFile, '');
        const result = spawnSync('bash', ['-c', compareStep.run], {
          env: {
            PATH: `${dir}:${requiredPath}`,
            GITHUB_OUTPUT: outputFile,
            GITHUB_SHA: RUN_SHA,
            GITHUB_JOB: 'deploy-test',
            GITHUB_REPOSITORY: 'owner/repo',
          },
          encoding: 'utf8',
        });
        if (result.status === null) {
          throw new Error(`require-main-head step did not exit: signal ${result.signal}`, {
            cause: result.error,
          });
        }
        return { status: result.status, output: fs.readFileSync(outputFile, 'utf8') };
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }

    it('exposes the comparison step output as outputs.current', () => {
      expect(action.outputs.current.value).toBe(`\${{ steps.${compareStep.id}.outputs.current }}`);
    });

    it('reports current=true when the run commit is the head of main', () => {
      expect(runGate(RUN_SHA)).toEqual({ status: 0, output: 'current=true\n' });
    });

    it('reports current=false when a newer commit is the head of main', () => {
      expect(runGate('b'.repeat(40))).toEqual({ status: 0, output: 'current=false\n' });
    });

    it('fails when the head of main cannot be read as a commit SHA', () => {
      expect(runGate('null')).toEqual({ status: 1, output: '' });
    });
  });

  it('replaces PR runs on both draft transitions even without a new commit', () => {
    expect(pr.on).toEqual({
      pull_request: {
        branches: ['main'],
        types: ['opened', 'synchronize', 'reopened', 'ready_for_review', 'converted_to_draft'],
      },
    });
    for (const name of ['static-checks', 'tests']) {
      expect(main.jobs[name]).toEqual({ ...pr.jobs[name], if: "inputs.recovery_sha == ''" });
    }
  });

  it('keeps draft builds and non-browser checks but defers the browser pipelines', () => {
    for (const job of [
      'quality',
      'lint',
      'links',
      'actions-lock',
      'catalogues',
      'test-root',
      'test-web',
      'test-api-worker',
    ]) {
      expect(ciJob(job).if, job).toBeUndefined();
      expect(jobNeeds(ciJob(job)), job).toEqual([]);
    }
    for (const job of ['build-web', 'e2e', 'e2e-visual']) {
      expect(ciJob(job).if, job).toBe(
        "github.event_name != 'pull_request' || github.event.pull_request.draft == false",
      );
    }
    expect(jobNeeds(ciJob('merge-reports'))).toEqual(['e2e']);
  });

  it('never reports a draft without browser checks as a successful required check', () => {
    const mainGate = requireJob(main.jobs, 'ci-gate', 'ci.yml');
    const prGate = requireJob(pr.jobs, 'ci-gate', 'ci-pr.yml');
    const [draft, ...required] = z.array(z.record(z.string(), z.unknown())).parse(prGate.steps);
    expect(prGate.if).toBe('always()');
    expect({ ...prGate, if: "always() && inputs.recovery_sha == ''", steps: required }).toEqual(
      mainGate,
    );
    const run = z.string().parse(draft?.run);
    expect(draft).toEqual({
      name: 'Block merge until ready for review',
      if: 'github.event.pull_request.draft',
      run,
    });
    const result = spawnSync('bash', ['-e', '-c', run], {
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toMatch(/::error::Draft PR: browser checks deferred.*ready for review/);
  });

  it('keeps one top-level required check and the same unprivileged checks for ready PRs', () => {
    expect(Object.keys(pr.jobs).sort()).toEqual([
      'ci-gate',
      'fork-preview-build',
      'full-stack-build',
      'static-checks',
      'tests',
    ]);
    expect(pr.jobs['static-checks']).toEqual({ uses: './.github/workflows/ci-static.yml' });
    expect(pr.jobs.tests).toEqual({
      uses: './.github/workflows/ci-tests.yml',
      permissions: { contents: 'read', issues: 'write', 'pull-requests': 'write' },
    });
    for (const file of [pr, staticChecks, tests]) {
      expect(file.permissions).toEqual({ contents: 'read' });
      expect(nonGithubTokenSecretMentions(file)).toBe(0);
    }
    expect(rawCiJob('ci-gate').name ?? 'ci-gate').toBe('ci-gate');
    expect(requireJob(main.jobs, 'ci-gate', 'ci.yml').needs).toEqual(['static-checks', 'tests']);
    for (const [file, required] of [
      [staticChecks, ['quality', 'lint']],
      [
        tests,
        [
          'links',
          'actions-lock',
          'test-root',
          'test-web',
          'test-api-worker',
          'catalogues',
          'e2e',
          'e2e-visual',
        ],
      ],
    ] as const) {
      const condition = required.map((name) => `jobs.${name}.result == 'success'`).join(' && ');
      const { outputs } = z
        .object({ outputs: z.object({ 'required-passed': z.object({ value: z.string() }) }) })
        .parse(file.on.workflow_call);
      expect(normalizedCondition(outputs['required-passed'].value)).toBe(
        '${{ ' + condition + ' }}',
      );
      for (const name of required) expect(file.jobs).toHaveProperty(name);
    }
  });

  it('rejects missing or failed check results even if the other workflow passed', () => {
    const gate = z
      .object({
        steps: z.tuple([z.object({ env: z.record(z.string(), z.string()), run: z.string() })]),
      })
      .parse(rawCiJob('ci-gate')).steps[0];
    expect(gate.env).toEqual({
      STATIC_RESULT: '${{ needs.static-checks.outputs.required-passed }}',
      TESTS_PASSED: '${{ needs.tests.outputs.required-passed }}',
    });
    for (const staticResult of ['true', 'false', '']) {
      for (const testsPassed of ['true', 'false', '']) {
        const result = spawnSync('bash', ['-e', '-c', gate.run], {
          env: { STATIC_RESULT: staticResult, TESTS_PASSED: testsPassed },
        });
        expect(result.status).toBe(staticResult === 'true' && testsPassed === 'true' ? 0 : 1);
      }
    }
  });

  it('starts independent checks immediately and waits for all unit evidence before reporting', () => {
    for (const job of ['test-root', 'test-web', 'test-api-worker', 'build-web', 'e2e-visual']) {
      expect(jobNeeds(ciJob(job)), job).toEqual([]);
    }
    expect(jobNeeds(ciJob('e2e'))).toEqual(['build-web']);
    expect(jobNeeds(ciJob('failure-digest'))).toEqual([
      'e2e',
      'test-root',
      'test-web',
      'test-api-worker',
      'e2e-visual',
      'build-web',
      'links',
      'actions-lock',
      'catalogues',
    ]);
    expect(tests.on.workflow_call).toMatchObject({
      outputs: {
        'report-result': { value: '${{ jobs.merge-reports.result }}' },
        'digest-result': { value: '${{ jobs.failure-digest.result }}' },
      },
    });
  });

  it('partitions all root files exactly once locally and in CI without filtering engine shards', () => {
    expect(ciJob('test-root').strategy).toMatchObject({ matrix: { shard: [1, 2] } });
    const all = fs
      .globSync(z.array(z.string()).parse(rootConfig.test?.include), { cwd: ROOT_DIR })
      .sort();
    const files = (group: string) => {
      const { include, exclude } = rootPartition(group);
      return all.filter((file) =>
        include
          ? include.some((pattern) => path.matchesGlob(file, pattern))
          : !exclude.some((pattern) => path.matchesGlob(file, pattern)),
      );
    };
    expect([...files('1'), ...files('2')].sort()).toEqual(all);
    expect([...files('local'), ...files('integration')].sort()).toEqual(all);
    expect(files('2')).toEqual(['scripts/integration/new-game-night.test.mjs']);
    expect(files('integration')).toEqual(
      ['audio', 'combined', 'night'].map((name) => `scripts/integration/new-game-${name}.test.mjs`),
    );
    expect(files('local')).toEqual(
      expect.arrayContaining([
        'scripts/new-game.test.mjs',
        'scripts/release.test.mjs',
        'scripts/visual-preflight.test.mjs',
      ]),
    );
    expect(() => rootPartition('3')).toThrow('Unknown ROOT_TEST_GROUP');
    const steps = ciSteps('test-root');
    expect(steps.find(({ id }) => id === 'test-engine')?.run).toContain(
      '--shard=${{ matrix.shard }}/2',
    );
    const root = steps.find(({ id }) => id === 'test-root')?.run;
    expect(rawCiJob('test-root').steps).toContainEqual(
      expect.objectContaining({
        id: 'test-root',
        env: { ROOT_TEST_GROUP: '${{ matrix.shard }}' },
      }),
    );
    expect(root).toContain('--config vitest.partition.config.ts');
    expect(root).not.toContain('--testNamePattern');
    expect(root).not.toContain('--shard');
  });

  it('cancels only the same PR workflow, not main or independent browser dispatches', () => {
    expect(main.concurrency).toBeUndefined();
    expect(readCiFile('e2e-visual.yml').concurrency).toBeUndefined();
    expect(readCiFile('e2e-single-spec.yml').concurrency).toEqual({
      group: 'e2e-single-spec-${{ github.ref }}-${{ inputs.spec }}-${{ inputs.weekly }}',
      'cancel-in-progress': true,
    });
    expect(pr.concurrency).toEqual({
      group: 'ci-${{ github.event.pull_request.number }}',
      'cancel-in-progress': true,
    });
  });

  it('lets a cancelled run stop at once: only ci-gate runs after cancellation', () => {
    const conditionSchema = z.object({
      if: z.string().optional(),
      steps: z.array(z.object({ if: z.string().optional() })).optional(),
    });
    // ci.yml and every reusable workflow its jobs call, job and step conditions alike.
    const workflows = [
      { file: CI_WORKFLOW_FILE, jobs: rawCiJobs },
      ...collectCalledWorkflows(rawCiJobs, CI_WORKFLOW_FILE).map(({ file, workflow }) => ({
        file,
        jobs: workflow.jobs,
      })),
    ];
    const alwaysConditions = workflows.flatMap(({ file, jobs: workflowJobs }) =>
      Object.entries(workflowJobs).flatMap(([name, rawJob]) => {
        const job = conditionSchema.parse(rawJob);
        return [
          { where: `${file} jobs.${name}.if`, condition: job.if, level: 'job' as const },
          // A job that calls a reusable workflow has no steps of its own.
          ...(job.steps ?? []).map((step, index) => ({
            where: `${file} jobs.${name}.steps[${index}].if`,
            condition: step.if,
            level: 'step' as const,
          })),
        ]
          .filter(
            ({ condition, level }) =>
              condition !== undefined && conditionRunsAfterCancellation(condition, level),
          )
          .map(({ where, condition }) => `${where}: ${condition}`);
      }),
    );
    expect(alwaysConditions).toEqual([
      ".github/workflows/ci.yml jobs.ci-gate.if: always() && inputs.recovery_sha == ''",
    ]);
  });

  it('keeps fork failure digests in the step summary without attempting PR writes', () => {
    const steps = ciSteps('failure-digest');
    const postComment = steps.find((step) => step.run?.includes('--pr '));
    const forkSummary = steps.find(
      (step) =>
        step.run?.includes('node scripts/e2e-failure-digest.mjs') &&
        step.if?.includes('head.repo.full_name != github.repository'),
    );

    expect(postComment?.if).toBe(
      "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository",
    );
    expect(forkSummary?.if).toBe(
      "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name != github.repository",
    );
    expect(forkSummary?.run).toContain('--e2e-result ${{ needs.e2e.result }}');
    expect(forkSummary?.run).not.toContain('--pr');
    expect(forkSummary?.run).not.toContain('--ledger');
  });

  it('includes every workspace quality task and builds the engine before its consumers', () => {
    expect(ciSteps('quality')).toContainEqual({
      run: 'pnpm exec turbo run build typecheck knip',
    });
    const report: unknown = JSON.parse(
      execFileSync(
        'pnpm',
        [
          'exec',
          'turbo',
          'run',
          'build',
          'typecheck',
          'lint',
          'knip',
          'format',
          'test',
          '--dry=json',
        ],
        {
          cwd: ROOT_DIR,
          encoding: 'utf8',
          maxBuffer: 16 * 1024 * 1024,
        },
      ),
    );
    const { tasks } = z
      .object({
        tasks: z.array(
          z.object({
            taskId: z.string(),
            command: z.string(),
            dependencies: z.array(z.string()),
          }),
        ),
      })
      .parse(report);
    const engineConsumers = [
      '//#knip',
      '//#lint',
      '//#test',
      '//#typecheck',
      '@game-judge/api-worker#test',
      '@game-judge/api-worker#typecheck',
      '@game-judge/game-engine#test',
    ];
    const requiredTasks = [
      ...engineConsumers,
      '//#format',
      '@game-judge/game-engine#build',
      '@game-judge/game-engine#typecheck',
      '@game-judge/web#build',
      '@game-judge/web#typecheck',
      '@game-judge/web#test',
    ];
    for (const taskId of requiredTasks) {
      const task = tasks.find((candidate) => candidate.taskId === taskId);
      expect(task).toBeDefined();
      expect(task?.command).not.toBe('<NONEXISTENT>');
      if (engineConsumers.includes(taskId)) {
        expect(task?.dependencies).toContain('@game-judge/game-engine#build');
      }
    }
  });
});

describe('CI Playwright shard coverage', () => {
  const visual = readCiFile('e2e-visual.yml');
  const visualJob = requireJob(visual.jobs, 'visual', 'e2e-visual.yml');

  it('keeps extended mobile coverage manual and out of the normal PR matrix', () => {
    const workflow = readCiFile('e2e-single-spec.yml');
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
    expect(workflow.on.workflow_dispatch).toMatchObject({
      inputs: {
        spec: { type: 'string', default: 'playground.spec.ts' },
        weekly: { type: 'boolean', default: false },
      },
    });
    expect(workflow.jobs['e2e-single']).toMatchObject({
      uses: './.github/workflows/e2e-run.yml',
      with: {
        specs: "${{ inputs.weekly && 'playground.spec.ts' || inputs.spec }}",
        shard: "${{ inputs.weekly && 'mobile-weekly' || 'single' }}",
      },
    });
    expect(layoutSizes(false)).toEqual([
      [360, 800],
      [430, 932],
      [844, 390],
      [768, 1024],
    ]);
    expect(layoutSizes(true)).toEqual([
      ...layoutSizes(false),
      [599, 844],
      [600, 844],
      [839, 900],
      [840, 900],
      [1024, 768],
    ]);
    const entries = [
      { group: 'avalon', scene: 'vote' },
      { group: 'storyrelay', scene: 'writing' },
    ];
    expect(mobileCoverage(entries, 'avalon', false).scenes).toEqual([entries[0]]);
    expect(() => mobileCoverage(entries, 'werewolf', false)).toThrow('Missing Playground group');
    expect(() => mobileCoverage(entries, 'avalon', true)).toThrow('Missing mobile scene');
    expect(() => mobileCoverage(entries, undefined, false)).toThrow('Missing mobile scene');
  });

  it('uses the shallow event checkout for every scope and exposes scope only on dispatch', () => {
    const producer = requireJob(visual.jobs, 'build-visual', 'e2e-visual.yml');
    const steps = z.array(z.record(z.string(), z.unknown())).parse(producer.steps);
    const checkout = steps.find((step) => String(step.uses).startsWith('actions/checkout@'));
    expect(checkout?.with).toEqual({ 'persist-credentials': false });
    const trigger = z.object({ inputs: z.record(z.string(), z.unknown()) });
    const dispatch = trigger.parse(visual.on.workflow_dispatch);
    expect(Object.keys(dispatch.inputs).sort()).toEqual(['scope', 'target', 'update']);
    expect(dispatch.inputs.scope).toMatchObject({
      options: ['Full', 'Auto', 'Target'],
      default: 'Full',
    });
    expect(Object.keys(trigger.parse(visual.on.workflow_call).inputs)).toEqual(['update']);
    expect(steps.find((step) => step.id === 'plan')).toMatchObject({
      run: 'node scripts/visual-ci.mjs build',
      env: {
        MODE: '${{ inputs.scope }}',
        TARGET: '${{ inputs.target }}',
        GH_TOKEN: "${{ inputs.scope == 'Auto' && !inputs.update && github.token || '' }}",
        UPDATE: '${{ inputs.update }}',
        PR_HEAD: '${{ github.event.pull_request.head.sha }}',
      },
    });
  });

  it('shares one cross-origin visual build across manual and CI shards, never functional specs', () => {
    expect(rawCiJob('e2e-visual')).toEqual({
      if: "github.event_name != 'pull_request' || github.event.pull_request.draft == false",
      uses: './.github/workflows/e2e-visual.yml',
    });
    for (const event of ['workflow_call', 'workflow_dispatch']) {
      expect(visual.on[event]).toMatchObject({ inputs: { update: { default: false } } });
    }
    expect(visualJob).toMatchObject({
      needs: 'build-visual',
      uses: './.github/workflows/e2e-run.yml',
      with: {
        suite: 'visual',
        'build-web': false,
        'web-artifact': '${{ needs.build-visual.outputs.artifact }}',
      },
    });
    expect(visualJob.with).not.toHaveProperty('specs');
    const producer = requireJob(visual.jobs, 'build-visual', 'e2e-visual.yml');
    expect(producer).toMatchObject({
      outputs: { artifact: '${{ steps.dist.outputs.name }}' },
    });
    const steps = z.array(z.record(z.string(), z.unknown())).parse(producer.steps);
    expect(
      steps.find((step) => step.run === 'pnpm --filter @game-judge/web run build'),
    ).toMatchObject({
      env: { WEB_ASSET_BASE: 'http://127.0.0.1:8082/' },
    });
    expect(
      steps.find((step) => String(step.uses).startsWith('actions/upload-artifact@')),
    ).toMatchObject({
      with: { name: '${{ steps.dist.outputs.name }}' },
    });
    expect(rawCiJob('e2e').with).toMatchObject({
      'build-web': false,
      'web-artifact': '${{ needs.build-web.outputs.artifact }}',
    });
  });

  it('publishes complete candidates before the required PR comparison, even on visual drift', () => {
    const baselines = z
      .object({
        needs: z.tuple([z.literal('build-visual'), z.literal('visual')]),
        if: z.undefined().optional(),
        steps: z.array(
          z.object({
            id: z.string().optional(),
            if: z.string().optional(),
            with: z.object({ name: z.string().optional() }).optional(),
          }),
        ),
      })
      .parse(visual.jobs.baselines);
    const upload = baselines.steps.findIndex(
      (step) => step.with?.name === '${{ steps.merge.outputs.artifact }}',
    );
    const comparison = baselines.steps.findIndex((step) => step.id === 'compare');
    expect(upload).toBeGreaterThanOrEqual(0);
    expect(baselines.steps[upload]?.if).toBe("steps.merge.outputs.images != '0'");
    expect(comparison).toBeGreaterThan(upload);
    expect(baselines.steps[comparison]?.if).toBe(
      "${{ !inputs.update && steps.publish.outcome == 'success' }}",
    );
    expect(baselines.steps.find((step) => step.id === 'prepare')?.if).toBe(
      "${{ inputs.update && steps.publish.outcome == 'success' }}",
    );
    expect(
      baselines.steps.find((step) => step.with?.name?.startsWith('visual-review-index-'))?.if,
    ).toBe("${{ !cancelled() && steps.publish.outcome == 'success' }}");
  });

  it('accepts only the matching producer attempt or a standalone functional build', () => {
    const runner = requireJob(readCiFile('e2e-run.yml').jobs, 'run', 'e2e-run.yml');
    const { steps } = z
      .object({
        steps: z.array(z.object({ name: z.string().optional(), run: z.string().optional() })),
      })
      .parse(runner);
    const validate = z
      .string()
      .parse(steps.find(({ name }) => name === 'Validate bundle source')?.run);
    for (const [suite, inline, artifact, status] of [
      ['e2e', 'true', '', 0],
      ['e2e', 'false', 'web-dist-1', 0],
      ['visual', 'false', 'visual-web-dist-2', 0],
      ['visual', 'false', 'web-dist-2', 1],
      ['e2e', 'false', 'visual-web-dist-1', 1],
      ['visual', 'true', '', 1],
      ['e2e', 'false', '', 1],
    ] as const) {
      const result = spawnSync('bash', ['-e', '-c', validate], {
        env: { SUITE: suite, INLINE: inline, ARTIFACT: artifact },
      });
      expect(result.status).toBe(status);
    }
    const visualSteps = z.array(z.record(z.string(), z.unknown())).parse(runner.steps);
    expect(
      visualSteps.find((step) => step.name === 'Run visual gate (shard ${{ inputs.shard }})'),
    ).toMatchObject({
      env: { E2E_ASSET_ORIGIN_PORT: '8082' },
    });
  });

  it('covers every shard of each visual project exactly once', () => {
    const projects = z.enum(['visual-390', 'visual-viewports', 'visual-webkit-iphone']);
    expect(visualJob.strategy).toMatchObject({
      matrix: '${{ fromJSON(needs.build-visual.outputs.matrix) }}',
    });
    const full = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import {matrixFor} from './scripts/visual-ci.mjs';
      const tests=${JSON.stringify(projects.options)}.flatMap(project=>Array.from({length:3},()=>({project})));
      process.stdout.write(JSON.stringify({matrix:matrixFor({scope:'full',tests})}));`,
      ],
      { encoding: 'utf8' },
    );
    const { matrix } = z
      .object({
        matrix: z.object({
          include: z.array(
            z.object({
              project: projects,
              index: z.number().int().positive(),
              total: z.number().int().positive(),
            }),
          ),
        }),
      })
      .parse(JSON.parse(full));
    expect(matrix.include).toHaveLength(5);
    for (const project of projects.options) {
      const shards = matrix.include.filter((entry) => entry.project === project);
      expect(shards.length).toBeGreaterThan(0);
      expect(shards.map(({ index, total }) => `${index}/${total}`).sort()).toEqual(
        shards.map((_, i) => `${i + 1}/${shards.length}`).sort(),
      );
    }
  });

  it('verifies CDN bytes before Pages deployment after the complete CI gate', () => {
    const frontend = requireJob(main.jobs, 'deploy-frontend', 'ci.yml');
    const steps = ciSteps('deploy-frontend');
    const verifyIndex = steps.findIndex(
      (step) =>
        step.run ===
        'node scripts/verify-cdn-artifacts.mjs "${{ needs.publish-frontend-assets.outputs.cdn_base }}"',
    );
    const deployIndex = steps.findIndex((step) =>
      step.uses?.startsWith('cloudflare/wrangler-action@'),
    );
    expect(frontend.needs).toEqual(['ci-gate', 'deploy-api-worker', 'publish-frontend-assets']);
    const download = steps.findIndex((step) => step.uses?.startsWith('actions/download-artifact@'));
    const configure = steps.findIndex(
      (step) => step.run === 'node scripts/frontend-assets.mjs pages',
    );
    expect(download).toBeGreaterThanOrEqual(0);
    expect(configure).toBeGreaterThan(download);
    expect(steps[configure]?.env).toEqual({
      MAIN_SAME_ORIGIN_API: '${{ vars.MAIN_SAME_ORIGIN_API }}',
      MAIN_PUBLIC_MAINTENANCE: '${{ vars.MAIN_PUBLIC_MAINTENANCE }}',
    });
    expect(JSON.stringify(main.jobs['publish-frontend-assets'])).not.toMatch(
      /MAIN_SAME_ORIGIN_API|MAIN_PUBLIC_MAINTENANCE/,
    );
    expect(verifyIndex).toBeGreaterThan(configure);
    expect(deployIndex).toBeGreaterThan(verifyIndex);
    const promote = 'node scripts/frontend-assets.mjs promote';
    expect(steps.findIndex((step) => step.run === promote)).toBeGreaterThan(deployIndex);
    expect(ciSteps('publish-frontend-assets').map((step) => step.run)).not.toContain(promote);
  });

  it('runs every E2E spec exactly once', () => {
    const repositorySpecs = fs
      .readdirSync(E2E_SPEC_DIR)
      .filter((fileName) => fileName.endsWith('.spec.ts'))
      .sort();
    const configuredSpecs = getConfiguredE2eSpecs();

    expect(new Set(configuredSpecs).size).toBe(configuredSpecs.length);
    expect(configuredSpecs.sort()).toEqual(repositorySpecs);
  });
});

describe('CI Playwright environment', () => {
  const runStepSchema = z.object({
    jobs: z.record(
      z.string(),
      z.object({
        steps: z
          .array(
            z.object({
              run: z.string().optional(),
              env: z.record(z.string(), z.unknown()).optional(),
            }),
          )
          .optional(),
      }),
    ),
  });
  const runSteps = fs
    .readdirSync(WORKFLOW_DIR)
    .filter((fileName) => /\.ya?ml$/.test(fileName))
    .flatMap((fileName) =>
      Object.entries(
        runStepSchema.parse(parse(fs.readFileSync(path.join(WORKFLOW_DIR, fileName), 'utf8'))).jobs,
      ).flatMap(([job, { steps }]) =>
        (steps ?? []).flatMap(({ run, env }) =>
          run === undefined
            ? []
            : [{ where: `${fileName} jobs.${job}`, run: run.trim(), env: Object.keys(env ?? {}) }],
        ),
      ),
    );

  // A runner's apt sources are outside the run: a runner that came up without an Ubuntu
  // archive source failed `playwright install-deps` before any test ran. The pinned image
  // (scripts/lib/playwrightImage.mjs) ships the browsers with their libraries and fonts, so the
  // runner itself only merges blob reports and never installs or runs browsers.
  const PINNED_IMAGE_CLI = 'scripts/playwright-image.mjs';
  const HOST_PLAYWRIGHT_COMMANDS = ['merge-reports'];
  const imageRunSteps = runSteps.filter(({ run }) => run.includes(PINNED_IMAGE_CLI));

  it('runs browsers only inside the pinned Playwright image', () => {
    const offending = runSteps
      .filter(
        ({ run }) =>
          /\bapt(?:-get)?\b[^\n;&|]*\binstall\b/.test(run) ||
          [...run.matchAll(/\bplaywright(?:@\S+)?\s+(\S+)/g)].some(
            ([, command]) => !HOST_PLAYWRIGHT_COMMANDS.includes(command ?? ''),
          ),
      )
      .map(({ where, run }) => `${where}: ${run}`);
    expect(offending).toEqual([]);
  });

  it('invokes the pinned-image CLI as the whole step command', () => {
    const offending = imageRunSteps
      .filter(({ run }) => !run.startsWith(`node ${PINNED_IMAGE_CLI}`))
      .map(({ where, run }) => `${where}: ${run}`);
    expect(offending).toEqual([]);
  });

  // The container sees only the variables the step forwards: every step variable is either listed
  // in `--pass-env` or expanded by the shell in the run text itself (such as `$SPECS`).
  it('forwards every step variable of a pinned-image run into the container', () => {
    const unforwarded = imageRunSteps.flatMap(({ where, run, env }) => {
      const listed = [...run.matchAll(/--pass-env(?:=|\s+)(\S+)/g)].flatMap(([, names]) =>
        (names ?? '').split(','),
      );
      return env
        .filter((name) => !listed.includes(name) && !new RegExp(`\\$\\{?${name}\\b`).test(run))
        .map((name) => `${where}: ${name}`);
    });
    expect(unforwarded).toEqual([]);
  });

  // A failed job's re-run uploads its evidence again. download-artifact resolves a repeated name
  // to the highest artifact ID, which is not ordered by attempt, so every artifact a later job
  // reads per shard carries the run attempt and keeps its files under attempt-<n>/; consumers
  // extract all of them into one tree and keep each file's highest attempt with
  // scripts/lib/latestAttempt.mjs.
  it('names every per-shard evidence artifact per run attempt and reads its highest attempt', () => {
    const EVIDENCE_FAMILIES = ['blob-report-', 'failure-bundle-', 'test-results-'];
    const ATTEMPT_SUFFIX = '-attempt-${{ github.run_attempt }}';
    const stepsSchema = z.object({
      jobs: z.record(
        z.string(),
        z.object({
          steps: z
            .array(
              z.object({
                if: z.string().optional(),
                uses: z.string().optional(),
                run: z.string().optional(),
                with: z.record(z.string(), z.unknown()).optional(),
              }),
            )
            .optional(),
        }),
      ),
    });
    const workflowSteps = fs
      .readdirSync(WORKFLOW_DIR)
      .filter((file) => /\.ya?ml$/.test(file))
      .flatMap((file) =>
        Object.entries(
          stepsSchema.parse(parse(fs.readFileSync(path.join(WORKFLOW_DIR, file), 'utf8'))).jobs,
        ).flatMap(([job, { steps }]) =>
          (steps ?? []).map((step) => ({ where: `${file} ${job}`, step })),
        ),
      );
    const isEvidence = (value: unknown) =>
      typeof value === 'string' && EVIDENCE_FAMILIES.some((family) => value.startsWith(family));

    const uploads = workflowSteps.filter(
      ({ step }) =>
        step.uses?.startsWith('actions/upload-artifact@') && isEvidence(step.with?.name),
    );
    expect(uploads.map(({ where }) => where).sort()).toEqual([
      'ci-tests.yml test-api-worker',
      'ci-tests.yml test-root',
      'ci-tests.yml test-root',
      'ci-tests.yml test-web',
      'e2e-run.yml run',
      'e2e-run.yml run',
    ]);
    for (const { where, step } of uploads) {
      const name = String(step.with?.name);
      expect(`${where}: ${name.slice(-ATTEMPT_SUFFIX.length)}`).toBe(`${where}: ${ATTEMPT_SUFFIX}`);
      expect(`${where}: ${String(step.with?.['if-no-files-found'])}`).toBe(`${where}: error`);
    }
    const downloads = workflowSteps.filter(
      ({ step }) =>
        step.uses?.startsWith('actions/download-artifact@') && isEvidence(step.with?.pattern),
    );
    expect(downloads.map(({ where, step }) => `${where}: ${String(step.with?.pattern)}`)).toEqual([
      'ci-tests.yml merge-reports: blob-report-*',
      'ci-tests.yml failure-digest: failure-bundle-*',
      'ci-tests.yml failure-digest: test-results-*',
    ]);
    for (const { where, step } of downloads) {
      expect(`${where}: ${String(step.with?.['merge-multiple'])}`).toBe(`${where}: true`);
    }

    const mergeSteps = ciSteps('merge-reports');
    const selectIndex = mergeSteps.findIndex(
      (step) =>
        step.run ===
        'node scripts/select-latest-attempt.mjs --in blob-report-attempts --out all-blob-reports',
    );
    const mergeIndex = mergeSteps.findIndex(
      (step) =>
        step.run === 'pnpm exec playwright merge-reports --reporter=html ./all-blob-reports',
    );
    expect(selectIndex).toBeGreaterThan(-1);
    expect(mergeIndex).toBeGreaterThan(selectIndex);
    expect(downloads[0]?.step.with?.path).toBe('blob-report-attempts');

    const digestRuns = ciSteps('failure-digest').flatMap((step) =>
      step.run?.startsWith('node scripts/e2e-failure-digest.mjs') ? [step.run] : [],
    );
    expect(digestRuns).toHaveLength(3);
    // The digest reads each tree from the directory its download extracts into.
    // Each option appears once: parseArgs keeps the last of repeated values.
    const optionValue = (run: string, option: string) => {
      const tokens = run.split(/\s+/);
      const index = tokens.indexOf(option);
      expect(index, `${option} is passed`).toBeGreaterThan(-1);
      expect(tokens.lastIndexOf(option), `${option} is passed once`).toBe(index);
      return tokens[index + 1];
    };
    for (const run of digestRuns) {
      expect(optionValue(run, '--bundles')).toBe(downloads[1]?.step.with?.path);
      expect(optionValue(run, '--test-results')).toBe(downloads[2]?.step.with?.path);
      // The run attempt is an expression spanning several tokens, so it is matched as text once
      // the option is known to appear once.
      expect(run.split(/\s+/).filter((token) => token === '--run-attempt')).toHaveLength(1);
      expect(run).toContain('--run-attempt ${{ github.run_attempt }}');
    }
  });

  // Producers write under attempt-<run attempt>/, which is what keeps attempts apart once the
  // consumers extract every artifact into one tree.
  it('writes every per-shard evidence file under its attempt directory', () => {
    const ATTEMPT_DIR = 'attempt-${{ github.run_attempt }}';
    const rawE2eRun = z
      .object({
        jobs: z.object({
          run: z.object({
            steps: z.array(
              z.object({
                id: z.string().optional(),
                env: z.record(z.string(), z.string()).optional(),
                run: z.string().optional(),
                uses: z.string().optional(),
                with: z.record(z.string(), z.unknown()).optional(),
              }),
            ),
          }),
        }),
      })
      .parse(parse(fs.readFileSync(path.join(WORKFLOW_DIR, 'e2e-run.yml'), 'utf8'))).jobs.run.steps;
    const testStep = rawE2eRun.find((step) => step.id === 'run-e2e');
    expect(testStep?.env?.E2E_BUNDLE_SHARD).toBe('${{ inputs.shard }}');
    // Each shard upload's root is the directory its producer writes attempt-<n>/ into.
    const uploadRoot = (family: string) =>
      String(
        rawE2eRun.find(
          (step) =>
            step.uses?.startsWith('actions/upload-artifact@') &&
            String(step.with?.name).startsWith(family),
        )?.with?.path,
      );
    expect(testStep?.env?.E2E_BUNDLE_DIR).toBe(`${uploadRoot('failure-bundle-')}${ATTEMPT_DIR}`);
    expect(testStep?.env?.PLAYWRIGHT_BLOB_OUTPUT_DIR).toBe(
      `${uploadRoot('blob-report-')}${ATTEMPT_DIR}`,
    );
    expect(testStep?.env?.PLAYWRIGHT_BLOB_OUTPUT_NAME).toBe('report-shard-${{ inputs.shard }}.zip');
    expect(testStep?.run).toContain(
      '--pass-env E2E_BUNDLE_RUN_ID,E2E_BUNDLE_SHARD,E2E_BUNDLE_DIR,PLAYWRIGHT_BLOB_OUTPUT_DIR,PLAYWRIGHT_BLOB_OUTPUT_NAME --',
    );

    const unitSuites = [
      ...ciSteps('test-root').filter((step) => step.id?.startsWith('test-')),
      ...ciSteps('test-web').filter((step) => step.id === 'test-web'),
      ...ciSteps('test-api-worker').filter((step) => step.id === 'test-api'),
    ];
    expect(unitSuites.map((step) => step.id)).toEqual([
      'test-engine',
      'test-root',
      'test-web',
      'test-api',
    ]);
    // Each suite that ran uploads its own results, so a suite that wrote none fails its upload.
    const unitUploads = [
      ...ciSteps('test-root'),
      ...ciSteps('test-web'),
      ...ciSteps('test-api-worker'),
    ].filter(
      (step) =>
        step.uses?.startsWith('actions/upload-artifact@') &&
        String(step.with?.name).startsWith('test-results-'),
    );
    expect(unitUploads.map((step) => `${String(step.with?.name)} if ${step.if}`)).toEqual(
      unitSuites.map((step) => {
        const suite = String(step.id).slice('test-'.length);
        return `test-results-${suite}-\${{ matrix.shard }}-attempt-\${{ github.run_attempt }} if \${{ !cancelled() && (steps.${step.id}.outcome == 'success' || steps.${step.id}.outcome == 'failure') }}`;
      }),
    );
    // Each suite writes its results under attempt-<n>/ inside the root its upload ships.
    unitSuites.forEach((step, index) => {
      const suite = String(step.id).slice('test-'.length);
      // The value spans the whitespace inside its ${{ }} expressions and ends at .json.
      const outputFile = /--outputFile=(.+?\.json)(?:\s|$)/.exec(String(step.run))?.[1];
      expect(`${step.id}: ${outputFile}`).toBe(
        `${step.id}: \${{ github.workspace }}/${String(unitUploads[index]?.with?.path)}${ATTEMPT_DIR}/test-results-${suite}-\${{ matrix.shard }}.json`,
      );
    });
    // A failing suite does not skip the others: each runs once the engine is built.
    for (const step of unitSuites.slice(0, 2)) {
      expect(`${step.id}: ${step.if}`).toBe(
        `${step.id}: \${{ !cancelled() && steps.build-engine.outcome == 'success' }}`,
      );
    }
  });

  // Every shard that ran tests uploads its bundle, the reporter writing an empty one on a green
  // run, so a green re-run yields an attempt that says the shard is green.
  it('uploads the failure bundle of a shard on every attempt that ran tests', () => {
    const e2eRunSteps = z
      .object({
        jobs: z.object({
          run: z.object({
            steps: z.array(
              z.object({
                id: z.string().optional(),
                if: z.string().optional(),
                uses: z.string().optional(),
                with: z.record(z.string(), z.unknown()).optional(),
              }),
            ),
          }),
        }),
      })
      .parse(parse(fs.readFileSync(path.join(WORKFLOW_DIR, 'e2e-run.yml'), 'utf8'))).jobs.run.steps;
    const RAN_TESTS =
      "${{ !cancelled() && (steps.run-e2e.outcome == 'success' || steps.run-e2e.outcome == 'failure') }}";
    const testStep = e2eRunSteps.find((step) => step.id === 'run-e2e');
    expect(testStep?.if).toBe("inputs.suite == 'e2e'");
    for (const family of ['blob-report-', 'failure-bundle-']) {
      const upload = e2eRunSteps.find(
        (step) =>
          step.uses?.startsWith('actions/upload-artifact@') &&
          String(step.with?.name).startsWith(family),
      );
      const condition =
        family === 'blob-report-'
          ? RAN_TESTS
          : "${{ !cancelled() && (steps.run-e2e.outcome == 'success' || steps.run-e2e.outcome == 'failure' || steps.run-visual.outcome == 'success' || steps.run-visual.outcome == 'failure') }}";
      expect(`${family}: ${upload?.if}`).toBe(`${family}: ${condition}`);
    }
    const downloads = ciSteps('failure-digest').filter((step) =>
      step.uses?.startsWith('actions/download-artifact@'),
    );
    expect(downloads.map((step) => step['continue-on-error'])).toEqual([undefined, undefined]);
  });

  // merge-reports also runs when e2e failed, so re-running failed shards uploads the report a
  // second time, and a repeated name would resolve by artifact ID rather than attempt.
  it('names the e2e report Pages artifact per run attempt and deploys that name', () => {
    const NAME_OUTPUT = '${{ steps.pages-artifact.outputs.name }}';
    const mergeSteps = ciSteps('merge-reports');
    const nameStep = mergeSteps.find((step) => step.id === 'pages-artifact');
    const upload = mergeSteps.find((step) =>
      step.uses?.startsWith('actions/upload-pages-artifact@'),
    );
    const deploy = ciSteps('deploy-e2e-report').find((step) =>
      step.uses?.startsWith('actions/deploy-pages@'),
    );
    expect(nameStep?.run).toBe(
      'echo "name=github-pages-${GITHUB_RUN_ATTEMPT}" >> "$GITHUB_OUTPUT"',
    );
    expect(upload?.if).toBe("steps.pages-artifact.outcome == 'success'");
    expect(upload?.with?.name).toBe(NAME_OUTPUT);
    expect(
      z.object({ outputs: z.record(z.string(), z.string()) }).parse(rawCiJob('merge-reports'))
        .outputs['pages-artifact'],
    ).toBe(NAME_OUTPUT);
    expect(tests.on.workflow_call).toMatchObject({
      outputs: {
        'pages-artifact': {
          value:
            "${{ jobs.merge-reports.result == 'success' && jobs.merge-reports.outputs.pages-artifact || '' }}",
        },
      },
    });
    expect(deploy?.with?.artifact_name).toBe('${{ needs.tests.outputs.pages-artifact }}');
  });
});
