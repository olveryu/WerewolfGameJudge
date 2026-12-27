import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

import { branchChanges, files, requireClean } from './lib/preflight.mjs';
import { visualImpact } from './lib/visualImpact.mjs';

function plan(worktree) {
  const { sha, base, changes } = branchChanges(worktree);
  const inventory = (
    worktree
      ? files('ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'e2e')
      : files('ls-tree', '-rz', '--name-only', sha, '--', 'e2e')
  ).filter(
    (file) =>
      (file.endsWith('.spec.ts') || /^e2e\/specs\/[\w-]+\.spec\.ts\.tmpl$/.test(file)) &&
      (!worktree || existsSync(file)),
  );
  return { sha, base, ...visualImpact(changes, inventory) };
}

function runSuite(kind, specs, full, groups) {
  const visual = kind === 'visual';
  const report = resolve(`test-results/preflight-${kind}-${process.pid}.json`);
  rmSync(report, { force: true });
  const filters = full ? [] : specs.map((file) => `${file.replaceAll('.', '\\.')}$`);
  const runner = visual
    ? ['scripts/e2e-visual.mjs']
    : ['node_modules/@playwright/test/cli.js', 'test'];
  const env = {
    ...process.env,
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
    PLAYWRIGHT_JSON_OUTPUT_FILE: report,
    E2E_PREFLIGHT: '1',
  };
  if (!visual) {
    env.WEB_PORT = '18091';
    env.E2E_BASE_URL = 'http://localhost:18091';
    env.E2E_PREFLIGHT_GROUPS = groups.join(',');
  }
  execFileSync(
    process.execPath,
    [
      ...runner,
      ...filters,
      '--workers=1',
      '--forbid-only',
      '--retries=0',
      '--update-snapshots=none',
      '--reporter=list,json',
    ],
    { stdio: 'inherit', env },
  );
  const { stats, suites, errors } = JSON.parse(readFileSync(report, 'utf8'));
  if (
    !Number.isSafeInteger(stats.expected) ||
    stats.expected < specs.length ||
    stats.skipped !== 0 ||
    stats.flaky !== 0 ||
    stats.unexpected !== 0 ||
    errors.length ||
    specs.some(
      (file) =>
        !suites.some((suite) => `e2e/${visual ? 'visual' : 'specs'}/${suite.file}` === file),
    )
  ) {
    throw new Error(`Incomplete ${kind} comparison: ${report}`);
  }
}

function verify(request, mode) {
  const { sha, base, scope, specs, journeys, groups } = request;
  if (request.missingJourneys)
    throw new Error(`[preflight] Missing required journeys: ${request.missingJourneys.join(', ')}`);
  if (request.retiredJourneys)
    console.log('[preflight] retired journeys:', ...request.retiredJourneys);
  if (request.uncoveredGames)
    console.log('[preflight] no matching game journey:', ...request.uncoveredGames);
  console.log(`[preflight] ${sha} base=${base} visual=${scope}`, ...journeys, ...specs);
  if (scope === 'full' && !specs.length) throw new Error('Missing visual spec inventory');
  for (const [kind, required] of [
    ['browser', journeys],
    ['visual', specs],
  ]) {
    if (!required.length) continue;
    const full = kind === 'visual' && scope === 'full';
    runSuite(kind, required, full, groups);
    if (mode === '--run') requireClean(sha);
  }
}

const [mode, ...extra] = process.argv.slice(2);
if (extra.length || ![undefined, '--run', '--worktree'].includes(mode))
  throw new Error('Use no arguments to plan, --run for HEAD or --worktree for local edits');
const request = plan(mode === '--worktree');
if (!mode) console.log(JSON.stringify(request));
else {
  if (mode === '--run') requireClean(request.sha);
  verify(request, mode);
}
