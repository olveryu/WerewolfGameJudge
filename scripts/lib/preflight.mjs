import { execFileSync } from 'node:child_process';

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

/** A recommendation, never permission to skip PR integration coverage. */
export function affectsGenerator(changes) {
  return changes.some(
    (file) =>
      inputs.has(file) ||
      !(
        /^(?:docs\/.*|[^/]+|\.agents\/.*)\.md$/.test(file) ||
        /^packages\/web\/src\/(?:routes|features|games)\/.*\.css$/.test(file) ||
        /^e2e\/(?:specs|visual)\//.test(file)
      ),
  );
}
