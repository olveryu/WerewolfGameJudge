import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { relative } from 'node:path';
import { z } from 'zod';

import { playwrightImageFor } from './playwrightImage.mjs';
import { files, git } from './preflight.mjs';
import { selectScenes, visualSelection } from './visualImpact.mjs';
import { digest } from './visualSnapshot.mjs';
import { evidenceState } from '../visual-evidence.mjs';

const require = createRequire(import.meta.url);
export const visualWorkflow = '.github/workflows/e2e-visual.yml';
export const repository = 'olveryu/WerewolfGameJudge';

/** Bind the renderer, dependencies, build inputs and gate implementation to the checkout. */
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
      'playwright.candidates.config.ts',
      'scripts',
      'e2e/visual-comparison',
      'e2e/reporters',
      '.github/workflows',
      'packages/web/vite.config.ts',
    ),
  ]);
}

const sha = z.string().regex(/^[a-f0-9]{40}$/);
const commit = z.object({ sha });
const filePath = z
  .string()
  .min(1)
  .refine(
    (path) =>
      !path.includes('\0') &&
      !path.split('/').some((segment) => !segment || segment === '.' || segment === '..'),
  );
const comparison = z.object({
  base_commit: commit,
  merge_base_commit: commit,
  status: z.enum(['ahead', 'behind', 'identical', 'diverged']),
  ahead_by: z.int().nonnegative(),
  behind_by: z.int().nonnegative(),
  total_commits: z.int().nonnegative(),
  commits: z.array(commit),
  files: z.array(
    z.object({
      status: z.enum(['added', 'removed', 'modified', 'renamed', 'copied', 'changed']),
      filename: filePath,
      previous_filename: filePath.optional(),
    }),
  ),
});

/** GitHub caps changed files at 300, even when the commits are paginated. */
export function compareChanges(checkout, ref = 'main', request = spawnSync) {
  sha.parse(checkout);
  if (ref !== 'main') sha.parse(ref);
  const response = request('gh', ['api', `repos/${repository}/compare/${ref}...${checkout}`], {
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 32 * 1024 * 1024,
  });
  let base = null;
  const full = (reason) => ({ base, reason, changes: [] });
  if (response.error) {
    if (response.error.code === 'ETIMEDOUT') return full('Compare API timed out');
    if (response.error.code === 'ENOBUFS') return full('Compare API response too large');
    throw response.error;
  }
  if (response.status !== 0) return full('Compare API request failed');
  let raw;
  try {
    raw = JSON.parse(response.stdout);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return full('Compare API returned invalid JSON');
  }
  const resolved = sha.safeParse(raw?.base_commit?.sha);
  if (!resolved.success || (ref !== 'main' && ref !== resolved.data))
    return full('Unverified comparison base');
  base = resolved.data;
  if (Array.isArray(raw.files) && raw.files.length >= 300)
    return full('Compare API reached the 300-file limit');
  const parsed = comparison.safeParse(raw);
  if (!parsed.success || raw.truncated === true) return full('Incomplete Compare API response');
  const {
    status,
    ahead_by: ahead,
    behind_by: behind,
    total_commits,
    commits,
    files,
    merge_base_commit: merge,
  } = parsed.data;
  const expected = ahead ? (behind ? 'diverged' : 'ahead') : behind ? 'behind' : 'identical';
  if (
    status !== expected ||
    ahead !== total_commits ||
    commits.length !== ahead ||
    (ahead ? commits.at(-1).sha : merge.sha) !== checkout ||
    (merge.sha === base) !== (behind === 0) ||
    (merge.sha === checkout) !== (ahead === 0) ||
    new Set(commits.map((entry) => entry.sha)).size !== ahead ||
    (base === checkout) !== (status === 'identical') ||
    Boolean(files.length) !== Boolean(ahead)
  )
    return full('Unverified comparison range or incomplete history');
  const changes = new Set();
  const destinations = new Set();
  for (const file of files) {
    if (destinations.has(file.filename)) return full('Duplicate comparison path');
    destinations.add(file.filename);
    if (
      file.status === 'renamed' &&
      (!file.previous_filename || file.previous_filename === file.filename)
    )
      return full('Invalid previous rename path');
    if (file.previous_filename) changes.add(file.previous_filename);
    changes.add(file.filename);
  }
  return { base, reason: null, changes: [...changes].sort() };
}

/** Playwright's exact selector is a transport only; ownership comes exclusively from metadata. */
export function describeTest(test) {
  const project = test.parent.project().name;
  const titles = test.titlePath().slice(3);
  const file = relative(process.cwd(), test.location.file);
  const tags = test.tags.filter((tag) => tag.startsWith('@owner:'));
  const owner = tags.length === 1 ? tags[0].slice(7) : null;
  const planned = test.annotations
    .filter(({ type }) => type === 'visual-plan')
    .map(({ description }) => evidenceState.parse(JSON.parse(description)));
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
    ...(planned.length ? { planned } : {}),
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
export function planVisual({ manual, update, mode = 'Full', target = '' }, replay) {
  const checkout = git('rev-parse', 'HEAD').trim();
  if (!manual || update) {
    mode = 'Full';
    target = '';
  }
  let impact = { changes: [], base: null, reason: null };
  if (mode === 'Auto') {
    if (replay?.reason) {
      // A failed comparison expanded to every test. Rebuild that full inventory without a moving ref.
      impact = {
        changes: [],
        base: sha.nullable().parse(replay.base),
        reason: z.string().min(1).parse(replay.reason),
      };
    } else {
      impact = compareChanges(checkout, replay ? sha.parse(replay.base) : 'main');
      if (replay && impact.reason)
        throw new Error(`Cannot verify pinned comparison: ${impact.reason}`);
    }
  }
  const { changes, base, reason } = impact;
  const inventory = files('ls-tree', '-rz', '--name-only', checkout, '--', 'e2e').filter((f) =>
    f.endsWith('.spec.ts'),
  );
  const selection = visualSelection(reason ? 'Full' : mode, target, changes, inventory);
  const tests = selection.scope === 'skip' ? [] : selectScenes(selection, discoverTests());
  return { checkout, mode, target, base, reason, ...selection, tests };
}
