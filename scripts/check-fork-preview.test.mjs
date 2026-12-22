import { spawnSync } from 'node:child_process';

import { expect, it } from 'vitest';

const sha = 'a'.repeat(40);
const successfulRun = {
  head_repository: { id: 2 },
  head_branch: 'feature',
  run_number: 1,
  conclusion: 'success',
};

function checkPreview({ actor = 'owner', head = sha, repoId = 2, runs = [successfulRun] } = {}) {
  return spawnSync(
    'bash',
    [
      '-c',
      `gh() {
        case "$2" in
          repos/owner/game/pulls/713) echo "$PR" ;;
          repos/owner/game/actions/workflows/ci.yml/runs\\?event=pull_request\\&head_sha="$APPROVED_SHA") echo "$RUNS" ;;
          *) return 1 ;;
        esac
      }
      source scripts/check-fork-preview.sh`,
    ],
    {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GITHUB_REPOSITORY: 'owner/game',
        GITHUB_REPOSITORY_OWNER: 'owner',
        GITHUB_ACTOR: actor,
        PREVIEW_MAINTAINERS: 'alice,bob',
        PR_NUMBER: '713',
        APPROVED_SHA: sha,
        PR: JSON.stringify({
          state: 'open',
          base: { ref: 'main', repo: { id: 1 } },
          head: { ref: 'feature', sha: head, repo: { id: repoId } },
        }),
        RUNS: JSON.stringify({ workflow_runs: runs }),
      },
    },
  );
}

it('accepts the owner or an explicitly listed maintainer, not a partial login', () => {
  expect(checkPreview().status).toBe(0);
  expect(checkPreview({ actor: 'bob' }).status).toBe(0);
  expect(checkPreview({ actor: 'bo' }).stdout).toContain('listed preview maintainer');
});

it('rejects a changed fork head and same-repository branches', () => {
  expect(checkPreview({ head: 'b'.repeat(40) }).stdout).toContain('reviewed head SHA');
  expect(checkPreview({ repoId: 1 }).stdout).toContain('open fork PR');
});

it('requires the latest matching CI run to have passed', () => {
  const pending = { ...successfulRun, run_number: 2, conclusion: null };
  expect(checkPreview({ runs: [pending, successfulRun] }).stdout).toContain('must have succeeded');
  expect(checkPreview({ runs: [{ ...successfulRun, head_branch: 'other' }] }).status).toBe(1);
});
