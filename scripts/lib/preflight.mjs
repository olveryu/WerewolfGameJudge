import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { relative } from 'node:path';

import { SHARED_EDITS } from './new-game/generate.mjs';

export const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
export const files = (...args) =>
  git(...args)
    .split('\0')
    .filter(Boolean);

/** Keep removals and both sides of renames in the impact plan. */
export function branchChanges(worktree) {
  const sha = git('rev-parse', 'HEAD').trim();
  const base = git('merge-base', 'refs/remotes/origin/main', sha).trim();
  const changes = new Set(files('diff', '--no-renames', '--name-only', '-z', base, sha, '--'));
  if (worktree) {
    for (const name of files('diff', '--no-renames', '--name-only', '-z', sha, '--'))
      changes.add(name);
    for (const name of files('ls-files', '--others', '--exclude-standard', '-z')) changes.add(name);
  }
  return { sha, base, changes: [...changes].sort() };
}

export function requireClean(sha) {
  if (
    git('rev-parse', 'HEAD').trim() !== sha ||
    git('status', '--porcelain=v1', '-z', '--untracked-files=all')
  ) {
    throw new Error(`Expected a clean checkout of ${sha}; use --worktree for local edits`);
  }
}

const inputs = new Set(SHARED_EDITS.map(({ file }) => file));
for (const file of ['.prettierrc.json', '.prettierignore', 'eslint.config.mjs']) inputs.add(file);

const GENERATOR_INPUT =
  /^(?:scripts\/(?:lib\/new-game\/|lib\/catalogues\/registry\.mjs$|new-game\.mjs$)|packages\/api-worker\/migrations\/|contracts\/d1MigrationManifest\.json$)/;

/** Files the generator renders, edits, replays or formats with; other changes never alter its output. */
export function affectsGenerator(changes) {
  return changes.some((file) => inputs.has(file) || GENERATOR_INPUT.test(file));
}

/** Give each Vitest project its sources and explicit tests in one related run. */
export function relatedSuites(changes, tests, reasons = []) {
  const suites = new Map();
  function add(owner, file) {
    if (!suites.has(owner)) suites.set(owner, new Set());
    suites.get(owner).add(relative(owner ? `packages/${owner}` : '.', file));
  }

  const required = new Set();
  function include(test, because) {
    required.add(test);
    reasons.push({ test, because });
  }
  for (const test of tests) include(test, 'explicit');
  for (const file of changes) {
    if (affectsGenerator([file])) include('scripts/new-game.test.mjs', file);
    if (file === 'eslint.config.mjs') include('scripts/lint.test.mjs', file);
    if (/^packages\/api-worker\/migrations\/|^contracts\/d1MigrationManifest\.json$/.test(file)) {
      for (const name of ['d1Catalog', 'd1MigrationRules', 'd1MigrationSetup', 'architecture'])
        include(`contracts/${name}.contract.test.ts`, file);
    }
    if (/^\.github\/workflows\/|^e2e\/(?:specs|visual)\/.*\.spec\.ts$/.test(file))
      include('contracts/ciE2eCoverage.contract.test.ts', file);
    if (/^scripts\/(?:visual-)?preflight\.mjs$|^\.husky\/pre-push$/.test(file))
      include('scripts/visual-preflight.test.mjs', file);
    if (
      [
        '.github/workflows/ci.yml',
        '.github/workflows/ci-static.yml',
        'scripts/release.mjs',
      ].includes(file)
    )
      include('scripts/release.test.mjs', file);
    if (!existsSync(file) || file.startsWith('scripts/integration/')) continue;
    const owner = file.match(/^packages\/(api-worker|game-engine|web)\//)?.[1];
    if (!owner && !/^(scripts|contracts|e2e\/helpers)\//.test(file)) continue;
    if (/\.test\.[cm]?[jt]sx?$/.test(file)) {
      include(file, 'changed test');
    } else if (
      /\.(?:[cm]?[jt]sx?|css|json)$/.test(file) &&
      (!owner || file.startsWith(`packages/${owner}/src/`))
    ) {
      add(owner ?? '', file);
      // All three consumers alias the engine to its sources, not the built package.
      if (owner === 'game-engine') {
        for (const consumer of ['', 'web', 'api-worker']) add(consumer, file);
      }
    }
  }
  for (const file of required) {
    if (
      !/^(?:contracts|scripts|packages\/(?:api-worker|game-engine|web))\/[\w./-]+\.test\.[cm]?[jt]sx?$/.test(
        file,
      ) ||
      file.includes('..') ||
      file.startsWith('scripts/integration/') ||
      !existsSync(file)
    )
      throw new Error(`Expected an existing ordinary test path: ${file}`);
    add(file.match(/^packages\/([^/]+)\//)?.[1] ?? '', file);
  }
  return suites;
}
