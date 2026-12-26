import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { REPO_ROOT } from '../lib/new-game/testFixtures.mjs';
/**
 * A private copy of the real repository tree with the heavy read-only
 * trees (dependencies, media assets) symlinked back in instead of
 * copied. Generation inside the copy sees the real prettier/eslint
 * environment without ever mutating the shared tree, so this is safe
 * to run in parallel with other suites.
 */
export function makeRealRepoCopy(context) {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'wgj-new-game-real-repo-'));
  context.onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const name of fs.readdirSync(REPO_ROOT)) {
    if (
      name === '.git' ||
      name === 'assets' ||
      name.startsWith('.new-game-') ||
      name === 'node_modules'
    ) {
      continue;
    }
    const sourcePath = path.join(REPO_ROOT, name);
    fs.cpSync(sourcePath, path.join(root, name), {
      recursive: true,
      filter: (source) =>
        !path.relative(REPO_ROOT, source).split(path.sep).includes('node_modules'),
    });
  }
  for (const linked of [
    'assets',
    'node_modules',
    'packages/game-engine/node_modules',
    'packages/api-worker/node_modules',
    'packages/web/node_modules',
  ]) {
    const real = path.join(REPO_ROOT, linked);
    if (fs.existsSync(real)) fs.symlinkSync(real, path.join(root, linked), 'dir');
  }
  return root;
}

export function typecheckFixture(root, project) {
  const require = createRequire(path.join(root, 'package.json'));
  try {
    execFileSync(
      process.execPath,
      [require.resolve('typescript/bin/tsc'), '--noEmit', '--project', project],
      { cwd: root, stdio: 'pipe', encoding: 'utf8' },
    );
  } catch (error) {
    throw new Error(
      `Fixture typecheck failed (${project}, ${root})\n${error.stdout ?? ''}${error.stderr ?? ''}`,
      { cause: error },
    );
  }
}
