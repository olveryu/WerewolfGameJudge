import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll } from 'vitest';

function commands(root) {
  const cwd = join(root, 'work');
  const env = {
    PATH: `${root}:${process.env.PATH}`,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ALLOW_PROTOCOL: 'file',
  };
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  const write = (file, text) => {
    const path = join(cwd, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, { mode: 0o755 });
  };
  return { root, cwd, env, git, write };
}

/** Seed once per suite. Copy the entire private HOME, including refs, hooks and relative remotes. */
export function gitFixture(setup) {
  let seed;
  const create = () => mkdtempSync(join(tmpdir(), 'wgj-git-'));
  const remove = (root) => rmSync(root, { recursive: true, force: true });
  beforeAll(() => {
    seed = create();
    const repo = commands(seed);
    mkdirSync(repo.cwd);
    repo.git('init', '-q', '-b', 'main');
    repo.git('config', 'user.name', 'Test');
    repo.git('config', 'user.email', 'test@example.invalid');
    setup(repo);
  });
  afterAll(() => {
    if (seed) remove(seed);
  });
  return (context) => {
    const root = create();
    context.onTestFinished(() => remove(root));
    cpSync(seed, root, { recursive: true });
    return commands(root);
  };
}
