import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

import { affectsGenerator, branchChanges, git, requireClean } from './lib/preflight.mjs';

const hook = process.argv[2] === '--hook';
const receipt = git('rev-parse', '--git-path', 'local-preflight.json').trim();
const run = (...args) =>
  execFileSync('corepack', ['pnpm', ...args], {
    stdio: 'inherit',
    env: { ...process.env, CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false' },
  });

function engineering() {
  run('exec', 'tsc', '--noEmit');
  run('run', 'knip');
  run('run', 'lint:css');
}

function identity() {
  return {
    sha: git('rev-parse', 'HEAD').trim(),
    main: git('rev-parse', '--verify', 'refs/remotes/origin/main').trim(),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    pnpm: execFileSync('corepack', ['pnpm', '--version'], { encoding: 'utf8' }).trim(),
  };
}

function reusable() {
  if (!existsSync(receipt) || git('status', '--porcelain', '-z', '--untracked-files=all'))
    return false;
  const refs = readFileSync(0, 'utf8').trim().split('\n');
  const current = identity();
  for (const ref of refs) {
    const [, object] = ref.split(' ');
    if (
      !object ||
      /^0+$/.test(object) ||
      git('rev-parse', `${object}^{commit}`).trim() !== current.sha
    )
      return false;
  }
  const saved = JSON.parse(readFileSync(receipt, 'utf8'));
  return (
    saved.engineering === 'passed' && JSON.stringify(saved.identity) === JSON.stringify(current)
  );
}

function scoped(tests) {
  const start = identity();
  requireClean(start.sha);
  const { changes } = branchChanges(false);
  const selected = new Set(tests);
  for (const file of changes) {
    if (
      existsSync(file) &&
      /^(scripts|contracts|packages)\/.*\.test\.[cm]?[jt]sx?$/.test(file) &&
      !file.startsWith('scripts/integration/')
    )
      selected.add(file);
  }
  if (affectsGenerator(changes)) {
    selected.add('scripts/new-game.test.mjs');
    console.log(
      'Generator integration required in CI; optional local diagnosis: pnpm run test:integration',
    );
  }
  const suites = new Map();
  for (const file of selected) {
    if (
      !/^(?:contracts|scripts|packages\/(?:api-worker|game-engine|web))\/[\w./-]+\.test\.[cm]?[jt]sx?$/.test(
        file,
      ) ||
      file.includes('..') ||
      file.startsWith('scripts/integration/') ||
      !existsSync(file)
    )
      throw new Error(`Expected an existing ordinary test path: ${file}`);
    const owner = file.match(/^packages\/([^/]+)\//)?.[1] ?? '';
    if (!suites.has(owner)) suites.set(owner, []);
    suites.get(owner).push(owner ? file.slice(`packages/${owner}/`.length) : file);
  }
  const changed = changes.filter((file) => existsSync(file)).map((file) => `./${file}`);
  rmSync(receipt, { force: true });
  engineering();
  if (changed.length) {
    run('exec', 'eslint', '--no-warn-ignored', ...changed);
    run('exec', 'prettier', '--ignore-unknown', '--check', ...changed);
  }
  for (const [owner, paths] of suites) {
    run(...(owner ? ['--filter', `@game-judge/${owner}`] : []), 'run', 'test', ...paths);
  }
  requireClean(start.sha);
  if (JSON.stringify(identity()) !== JSON.stringify(start))
    throw new Error('Preflight inputs changed');
  const temporary = `${receipt}.${process.pid}`;
  writeFileSync(
    temporary,
    JSON.stringify({ identity: start, engineering: 'passed', tests: [...selected] }),
  );
  renameSync(temporary, receipt);
}

if (!hook) scoped(process.argv.slice(2));
else if (reusable()) console.log('Reusing successful local engineering checks for this commit.');
else engineering();
