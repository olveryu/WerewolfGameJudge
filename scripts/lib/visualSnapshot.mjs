import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { files, git } from './preflight.mjs';

const inputs = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'assets',
  'packages/game-engine',
  'packages/web',
];

/** Digest a fixed ordered sequence with unambiguous file boundaries. */
export function digest(values) {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

export function fileDigest(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function changed(revision) {
  return [
    ...new Set([
      ...files('diff', '--no-renames', '--name-only', '-z', revision, '--', ...inputs),
      ...files('ls-files', '--others', '--exclude-standard', '-z', '--', ...inputs),
    ]),
  ]
    .sort()
    .map((name) => {
      if (!existsSync(name)) return [name, null];
      if (!lstatSync(name).isFile() || /(^|\/)\.env(?:\.|$)/.test(name))
        throw new Error(`Unsupported local input: ${name}`);
      return [name, fileDigest(name)];
    });
}

/** Pin commits before either build. WORKTREE includes staged, unstaged and untracked build inputs. */
export function pinSource(ref) {
  const local = ref === 'WORKTREE';
  const revision = git(
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${local ? 'HEAD' : ref}^{commit}`,
  ).trim();
  const changes = local ? changed(revision) : [];
  const tree = git('ls-tree', '-z', revision, '--', ...inputs);
  const inputDigest = digest([tree, changes]);
  return {
    source: { kind: 'offline', revision, inputDigest },
    verify() {
      if (
        local &&
        (git('rev-parse', 'HEAD').trim() !== revision ||
          digest([tree, changed(revision)]) !== inputDigest)
      )
        throw new Error('WORKTREE changed during capture; discard both sides');
    },
    extract(root) {
      const archive = join(root, 'source.tar');
      execFileSync('git', ['archive', '--output', archive, revision, '--', ...inputs]);
      execFileSync('tar', ['-xf', archive, '-C', root]);
      rmSync(archive);
      for (const [name, hash] of changes) {
        const target = join(root, name);
        if (hash === null) rmSync(target, { force: true });
        else {
          mkdirSync(dirname(target), { recursive: true });
          copyFileSync(name, target);
          assert.equal(fileDigest(target), hash, `Input drift: ${name}`);
        }
      }
      for (const dir of ['', 'packages/web', 'packages/game-engine']) {
        const manifest = join(dir, 'package.json');
        assert.equal(
          fileDigest(join(root, manifest)),
          fileDigest(manifest),
          `Unsupported dependency change: ${manifest}`,
        );
        const modules = join(dir, 'node_modules');
        if (existsSync(modules)) symlinkSync(resolve(modules), join(root, modules), 'dir');
      }
      assert.equal(
        fileDigest(join(root, 'pnpm-lock.yaml')),
        fileDigest('pnpm-lock.yaml'),
        'Unsupported lockfile change',
      );
    },
  };
}
