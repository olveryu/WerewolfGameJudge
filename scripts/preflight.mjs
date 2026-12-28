import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

import { branchChanges, git, relatedSuites, requireClean } from './lib/preflight.mjs';

function run(args, env = {}) {
  execFileSync('corepack', ['pnpm', ...args], {
    stdio: 'inherit',
    env: { ...process.env, CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false', ...env },
  });
}

function engineering(sha) {
  const main = git('rev-parse', '--verify', 'refs/remotes/origin/main').trim();
  const pnpm = execFileSync('corepack', ['pnpm', '--version'], { encoding: 'utf8' }).trim();
  run(['exec', 'turbo', 'run', 'preflight:static', '--cache=local:rw'], {
    PREFLIGHT_CONTEXT: [sha, main, process.version, process.platform, process.arch, pnpm].join(':'),
  });
}

function checkPush() {
  const sha = git('rev-parse', 'HEAD').trim();
  const refs = readFileSync(0, 'utf8').trim().split('\n');
  const matches = refs.every((ref) => {
    const [, object] = ref.split(' ');
    return object && !/^0+$/.test(object) && git('rev-parse', `${object}^{commit}`).trim() === sha;
  });
  if (!matches || git('status', '--porcelain', '-z', '--untracked-files=all')) {
    run(['run', 'preflight:static']);
    return;
  }
  engineering(sha);
}

function scoped(tests, explain) {
  const { sha, base, changes } = branchChanges(explain);
  if (!explain) requireClean(sha);
  const reasons = [];
  const suites = relatedSuites(changes, tests, reasons);
  const changed = changes.filter((file) => existsSync(file)).map((file) => `./${file}`);
  // A removed or renamed root config can change the rules for untouched files.
  const fullLint = changes.some((file) => /^eslint\.config\.[cm]?[jt]s$/.test(file));
  if (explain) {
    console.log(
      JSON.stringify(
        {
          executed: false,
          sha,
          base,
          changes,
          dirty: Boolean(git('status', '--porcelain=v1', '-z', '--untracked-files=all')),
          static: 'preflight:static',
          lint: fullLint ? 'full' : changed,
          format: changed,
          related: [...suites].map(([owner, paths]) => ({
            owner: owner || 'root',
            paths: [...paths],
          })),
          reasons,
          manual:
            'Add dynamic/file-based test paths. Check affected builds/types separately. No push evidence.',
        },
        null,
        2,
      ),
    );
    return;
  }
  engineering(sha);
  if (fullLint) run(['run', 'lint']);
  else if (changed.length) run(['exec', 'eslint', '--no-warn-ignored', ...changed]);
  if (changed.length) run(['exec', 'prettier', '--ignore-unknown', '--check', ...changed]);
  for (const [owner, paths] of suites) {
    const project = owner ? ['--filter', `@game-judge/${owner}`] : [];
    const config = owner ? [] : ['--config', 'vitest.partition.config.ts'];
    const required = [...paths].some((file) => /\.test\.[cm]?[jt]sx?$/.test(file));
    run(
      [
        ...project,
        'exec',
        'vitest',
        'related',
        '--run',
        ...config,
        ...(required ? ['--no-passWithNoTests'] : []),
        ...paths,
      ],
      { ROOT_TEST_GROUP: 'local' },
    );
  }
  requireClean(sha);
}

if (process.argv[2] === '--hook') checkPush();
else if (process.argv[2] === '--plan') scoped(process.argv.slice(3), true);
else scoped(process.argv.slice(2), false);
