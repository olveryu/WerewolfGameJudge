import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { relative } from 'node:path';

import { playwrightImageFor } from './playwrightImage.mjs';
import { branchChanges, files, git } from './preflight.mjs';
import { selectScenes, visualSelection } from './visualImpact.mjs';
import { digest } from './visualSnapshot.mjs';

const require = createRequire(import.meta.url);
export const visualWorkflow = '.github/workflows/e2e-visual.yml';
export const repository = 'olveryu/WerewolfGameJudge';

/** Same pinned renderer, dependencies, build inputs and gate implementation for incremental proof. */
export function environmentDigest(ref) {
  return digest([
    playwrightImageFor(require('@playwright/test/package.json').version),
    git(
      'ls-tree',
      '-rz',
      ref,
      '--',
      '.nvmrc',
      'package.json',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'playwright.config.ts',
      'playwright.visual.config.ts',
      'scripts',
      'e2e/visual-comparison',
      'e2e/reporters',
      '.github/workflows',
      'packages/web/vite.config.ts',
    ),
  ]);
}

/** Only accept a successful full comparison, never a partial, update or untrusted branch artifact. */
export function verifiedAncestor(head, run, jobs, read = git, environment = environmentDigest) {
  if (
    run.repository?.full_name !== repository ||
    run.head_repository?.full_name !== repository ||
    run.event !== 'workflow_dispatch' ||
    run.path !== visualWorkflow ||
    run.conclusion !== 'success' ||
    !/^[a-f0-9]{40}$/.test(run.head_sha) ||
    run.head_sha === head ||
    !jobs.some(
      (job) =>
        job.run_id === run.id &&
        job.run_attempt === run.run_attempt &&
        job.head_sha === run.head_sha &&
        job.conclusion === 'success' &&
        job.steps.some(
          (step) =>
            step.name === 'Verified full visual comparison' && step.conclusion === 'success',
        ),
    )
  )
    return null;
  const base = run.head_sha;
  if (read('merge-base', base, head).trim() !== base || environment(head) !== environment(base))
    return null;
  return base;
}

/** Use a GitHub run ID rather than treating an arbitrary Git revision as verified. */
async function lookup(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (response.ok) return await response.json();
    process.stderr.write(`Visual history unavailable (${response.status}); using full coverage.\n`);
  } catch (error) {
    if (!(error instanceof TypeError) && error.name !== 'TimeoutError') throw error;
    process.stderr.write(`Visual history unavailable (${error.message}); using full coverage.\n`);
  }
  return null;
}

async function incrementalBase(head, id) {
  if (!/^[1-9]\d{0,15}$/.test(id)) throw new Error('Compare from expects a run ID');
  const url = `https://api.github.com/repos/${repository}/actions/runs/${id}`;
  const run = await lookup(url);
  if (
    !run ||
    String(run.id) !== id ||
    !Number.isSafeInteger(run.run_attempt) ||
    !/^[a-f0-9]{40}$/.test(run.head_sha)
  )
    return null;
  if (spawnSync('git', ['merge-base', '--is-ancestor', run.head_sha, head]).status !== 0)
    return null;
  const [jobs, artifacts] = await Promise.all([
    lookup(`${url}/attempts/${run.run_attempt}/jobs?per_page=100`),
    lookup(`${url}/artifacts?per_page=100`),
  ]);
  if (!jobs || !artifacts) return null;
  for (const name of [`visual-review-index-${run.run_attempt}`, 'visual-baselines']) {
    const matching = artifacts.artifacts.filter((item) => item.name === name);
    if (matching.length !== 1) return null;
    const [item] = matching;
    if (
      item.expired !== false ||
      !(Date.parse(item.expires_at) > Date.now()) ||
      item.workflow_run?.id !== run.id ||
      item.workflow_run.head_sha !== run.head_sha ||
      !(Date.parse(item.created_at) >= Date.parse(run.run_started_at))
    )
      return null;
  }
  return verifiedAncestor(head, run, jobs.jobs);
}

/** Playwright's exact selector is a transport only; ownership comes exclusively from metadata. */
export function describeTest(test) {
  const project = test.parent.project().name;
  const titles = test.titlePath().slice(3);
  const file = relative(process.cwd(), test.location.file);
  const tags = test.tags.filter((tag) => tag.startsWith('@owner:'));
  const owner = tags.length === 1 ? tags[0].slice(7) : null;
  if (
    !/^e2e\/visual\/[\w-]+\.spec\.ts$/.test(file) ||
    titles.some((title) => /[\r\n›]/.test(title))
  )
    throw new Error(`Unsupported visual selector: ${file}`);
  return {
    id: test.id,
    project,
    file,
    owner,
    selector: [`[${project}]`, file.slice('e2e/visual/'.length), ...titles].join(' › '),
  };
}

/** Playwright --list reporter. Does not launch a browser or start either application server. */
export default class VisualDiscovery {
  onBegin(_config, suite) {
    process.stdout.write(JSON.stringify(suite.allTests().map(describeTest)));
  }
  onError(error) {
    console.error(error.message);
  }
}

export function discoverTests() {
  return JSON.parse(
    execFileSync(
      process.execPath,
      [
        'node_modules/@playwright/test/cli.js',
        'test',
        '-c',
        'playwright.visual.config.ts',
        '--list',
        '--forbid-only',
        '--reporter=./scripts/lib/visualPlan.mjs',
      ],
      { encoding: 'utf8' },
    ),
  );
}

/** Scope inputs are accepted only by a direct manual preview. */
export async function planVisual({ manual, update, mode = 'Full', target = '', from = '' }) {
  const checkout = git('rev-parse', 'HEAD').trim();
  if (!manual || update) {
    mode = 'Full';
    target = '';
    from = '';
  }
  if (from && mode !== 'Auto') throw new Error('Compare from requires Auto');
  const verified = from ? await incrementalBase(checkout, from) : null;
  const fallback = Boolean(from && !verified);
  const { changes, base } =
    mode === 'Auto' && !fallback
      ? branchChanges(false, verified ?? undefined)
      : { changes: [], base: null };
  const inventory = files('ls-tree', '-rz', '--name-only', checkout, '--', 'e2e').filter((f) =>
    f.endsWith('.spec.ts'),
  );
  const selection = visualSelection(fallback ? 'Full' : mode, target, changes, inventory);
  const tests = selection.scope === 'skip' ? [] : selectScenes(selection, discoverTests());
  return { checkout, mode, target, from, base, fallback, ...selection, tests };
}
