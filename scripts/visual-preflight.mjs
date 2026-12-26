import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { playwrightImageFor } from './lib/playwrightImage.mjs';
import { visualImpact } from './lib/visualImpact.mjs';

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const commit = (ref) => git('rev-parse', '--verify', `${ref}^{commit}`).trim();
const zero = /^0{40}$|^0{64}$/;
const files = (...args) =>
  git(...args)
    .split('\0')
    .filter(Boolean);

function plan(sha, previous, worktree = false) {
  const base = git('merge-base', 'refs/remotes/origin/main', sha).trim();
  const changes = new Set();
  // Include the branch below a docs-only tip and any additional removals on a force push.
  for (const from of new Set([base, previous].filter(Boolean))) {
    for (const name of files('diff', '--no-renames', '--name-only', '-z', from, sha, '--'))
      changes.add(name);
  }
  if (worktree) {
    for (const name of files('diff', '--no-renames', '--name-only', '-z', sha, '--'))
      changes.add(name);
    for (const name of files('ls-files', '--others', '--exclude-standard', '-z')) changes.add(name);
  }
  const inventory = files('ls-tree', '-rz', '--name-only', sha, '--', 'e2e').filter((file) =>
    file.endsWith('.spec.ts'),
  );
  return { sha, base, ...visualImpact(changes, inventory) };
}

function environment() {
  const { version } = createRequire(import.meta.url)('@playwright/test/package.json');
  return [
    process.version,
    process.platform,
    process.arch,
    playwrightImageFor(version),
    process.env.DOCKER_DEFAULT_PLATFORM ?? 'native',
    process.env.E2E_ASSET_ORIGIN_PORT ?? '8082',
    process.env.CI ?? 'local',
  ].join(':');
}

function requireClean(sha) {
  if (commit('HEAD') !== sha || git('status', '--porcelain=v1', '-z', '--untracked-files=all')) {
    throw new Error(`Evidence requires a clean, unchanged checkout of ${sha}`);
  }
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
  return stats.expected;
}

function verify(request, mode) {
  const { sha, base, scope, specs, journeys, groups } = request;
  console.log(`[preflight] ${sha} base=${base} visual=${scope}`, ...journeys, ...specs);
  if (scope === 'full' && !specs.length) throw new Error('Missing visual spec inventory');
  for (const [kind, required] of [
    ['browser', journeys],
    ['visual', specs],
  ]) {
    if (!required.length) continue;
    const full = kind === 'visual' && scope === 'full';
    if (mode === '--worktree') {
      runSuite(kind, required, full, groups);
      continue;
    }
    const path = git('rev-parse', '--git-path', `preflight-${sha}-${kind}.json`).trim();
    const profile = kind === 'visual' ? environment() : `${environment()}:${groups.join(',')}`;
    const receipt = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
    if (
      receipt?.sha === sha &&
      receipt.base === base &&
      receipt.profile === profile &&
      receipt.kind === kind &&
      receipt.result === 'passed' &&
      Number.isSafeInteger(receipt.tests) &&
      receipt.tests >= required.length &&
      (!full || receipt.full === true) &&
      Array.isArray(receipt.specs) &&
      required.every((file) => receipt.specs.includes(file))
    ) {
      console.log(`[preflight] reused ${kind}: ${receipt.tests} tests (${profile})`);
      continue;
    }
    if (mode === '--pre-push') {
      throw new Error(
        `Missing or stale ${kind} evidence for ${sha} (${profile}). Run node scripts/visual-preflight.mjs --run on that clean commit${request.previous ? ` --against=${request.previous}` : ''}`,
      );
    }
    requireClean(sha);
    rmSync(path, { force: true });
    const tests = runSuite(kind, required, full, groups);
    requireClean(sha);
    writeFileSync(
      path,
      JSON.stringify({ sha, base, profile, kind, full, specs: required, tests, result: 'passed' }),
    );
  }
}

const [mode, against, ...extra] = process.argv.slice(2);
const objectId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
if (
  extra.length ||
  (against &&
    (mode !== '--run' || !/^--against=/.test(against) || !objectId.test(against.slice(10))))
) {
  throw new Error('Only --run accepts an optional --against=<remote SHA>');
}
if (mode === '--pre-push') {
  for (const line of readFileSync(0, 'utf8').split('\n').filter(Boolean)) {
    const fields = line.split(' ');
    if (fields.length !== 4 || ![fields[1], fields[3]].every((id) => objectId.test(id))) {
      throw new Error('Invalid Git pre-push ref update');
    }
    const [, local, , remote] = fields;
    if (zero.test(local)) continue;
    const previous = zero.test(remote) ? undefined : commit(remote);
    verify({ ...plan(commit(local), previous), previous }, mode);
  }
} else if (!mode || mode === '--run' || mode === '--worktree') {
  const request = plan(commit('HEAD'), against && commit(against.slice(10)), mode === '--worktree');
  if (!mode) console.log(JSON.stringify(request));
  else {
    if (mode === '--run') requireClean(request.sha);
    else console.log('[preflight] diagnostic working copy only; no push evidence will be issued');
    verify(request, mode);
  }
} else throw new Error('Use --run for a clean commit or --worktree for diagnosis only');
