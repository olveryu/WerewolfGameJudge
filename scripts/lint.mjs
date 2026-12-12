#!/usr/bin/env node
// Runs ESLint once per TypeScript program boundary, each group in its own Node process.
//
// Typed linting (typescript-eslint `projectService`) keeps every TypeScript program it builds in
// memory until the process exits. The repository has six programs (root, web, game-engine,
// api-worker, api-worker tests, e2e), and five of them load `packages/game-engine/src` again
// through the `@game-judge/game-engine/*` path alias, so a single `eslint .` holds all of them at
// once and crosses Node's default heap. One process per group holds only that group's programs.
//
// The last run lints the rest of the repository with the groups ignored, so every file is linted
// exactly once and a new directory needs no edit here. Arguments (`--fix`, `--prune-suppressions`,
// `--max-warnings=0`) are passed to every run; all runs share the root config and
// `eslint-suppressions.json`, whose unused-entry check only looks at the files a run lints.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const GROUPS = ['packages/web', 'packages/game-engine', 'packages/api-worker', 'e2e'];

const require = createRequire(import.meta.url);
const eslintPackageJson = require.resolve('eslint/package.json');
const eslintBin = path.join(
  path.dirname(eslintPackageJson),
  JSON.parse(readFileSync(eslintPackageJson, 'utf8')).bin.eslint,
);
const passThrough = process.argv.slice(2);

const runs = [
  ...GROUPS.map((dir) => ({ name: dir, args: [dir] })),
  {
    name: 'rest of the repository',
    args: ['.', ...GROUPS.flatMap((dir) => ['--ignore-pattern', `${dir}/`])],
  },
];

const failed = [];
for (const run of runs) {
  console.log(`\n▶ eslint: ${run.name}`);
  const startedAt = performance.now();
  const result = spawnSync(process.execPath, [eslintBin, ...run.args, ...passThrough], {
    stdio: 'inherit',
  });
  if (result.error) {
    throw new Error(`Could not start ESLint for ${run.name}`, { cause: result.error });
  }
  const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
  if (result.status === 0) {
    console.log(`✔ eslint: ${run.name} (${seconds}s)`);
  } else {
    const exit = result.signal ?? `exit ${result.status}`;
    console.error(`✖ eslint: ${run.name} (${exit}, ${seconds}s)`);
    failed.push(`${run.name} (${exit})`);
  }
}

if (failed.length > 0) {
  console.error(`\nESLint failed in: ${failed.join(', ')}`);
  process.exit(1);
}
