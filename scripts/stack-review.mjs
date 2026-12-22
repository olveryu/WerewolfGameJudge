import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

/** Read repository state from the base repository, not URLs supplied by a PR. */
export async function github(path, method = 'GET', body) {
  const response = await fetch(
    `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/${path}`,
    {
      method,
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${process.env.GH_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!response.ok) throw new Error(`GitHub ${method} ${path}: HTTP ${response.status}`);
  return response.json();
}

/** A new unapproved commit does not retire a published revision. */
export function requested(pr) {
  return (
    pr.state === 'open' &&
    pr.base.ref === 'main' &&
    pr.labels.some(({ name }) => name === 'full-stack-preview')
  );
}

async function checkProtection() {
  const environment = await github('environments/full-stack-preview');
  const reviewers = environment.protection_rules.flatMap((rule) =>
    rule.type === 'required_reviewers' ? rule.reviewers : [],
  );
  if (
    reviewers.length !== 1 ||
    reviewers[0].type !== 'User' ||
    reviewers[0].reviewer.login !== process.env.GITHUB_REPOSITORY_OWNER
  ) {
    throw new Error('full-stack-preview must require the repository owner as its only reviewer');
  }
}

/** Bind both independent Actions runs to the reviewed PR head. */
export async function review(read = github, wait = false) {
  const { workflow_run: build } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  if (
    build.path !== '.github/workflows/preview-build.yml' ||
    build.event !== 'pull_request' ||
    build.conclusion !== 'success' ||
    !/^[a-f0-9]{40}$/.test(build.head_sha)
  )
    throw new Error('Unexpected preview build');
  const { artifacts, total_count: count } = await read(
    `actions/runs/${build.id}/artifacts?per_page=100`,
  );
  const matches = artifacts.filter(
    (a) => !a.expired && new RegExp(`^stack-[1-9][0-9]*-${build.run_attempt}$`).test(a.name),
  );
  if (count !== artifacts.length || matches.length !== 1)
    throw new Error('Expected exactly one current preview artifact');
  const artifact = String(matches[0].id);
  const pr = matches[0].name.split('-')[1];
  if (build.display_title !== `Build full-stack PR #${pr}`)
    throw new Error('Build title does not match artifact');
  const current = await read(`actions/runs/${build.id}`);
  if (current.run_attempt !== build.run_attempt || current.conclusion !== 'success')
    throw new Error('Superseded preview build');
  for (let retry = 0; retry <= 100; retry++) {
    const pull = await read(`pulls/${pr}`);
    if (
      !requested(pull) ||
      pull.head.sha !== build.head_sha ||
      pull.head.repo?.id !== build.head_repository.id ||
      pull.head.ref !== build.head_branch
    ) {
      throw new Error(`PR #${pr} is no longer requested at ${build.head_sha}`);
    }
    const { workflow_runs: runs } = await read(
      `actions/workflows/ci.yml/runs?event=pull_request&head_sha=${build.head_sha}&per_page=100`,
    );
    const latest = runs
      .filter(
        (run) =>
          run.head_repository?.id === pull.head.repo.id &&
          run.head_branch === pull.head.ref &&
          run.head_sha === pull.head.sha,
      )
      .sort((a, b) => b.run_number - a.run_number)[0];
    if (latest?.conclusion === 'success') {
      const ci = `${latest.id}-${latest.run_attempt}`;
      if (
        !wait &&
        (process.env.PR_NUMBER !== pr ||
          process.env.ARTIFACT_ID !== artifact ||
          process.env.CI_REVISION !== ci)
      )
        throw new Error('Approved CI attempt or preview artifact changed');
      return { pr, artifact, ci, sha: build.head_sha };
    }
    if (!wait || latest?.conclusion || retry === 100)
      throw new Error(`PR #${pr}: CI ${latest?.id} not successful (${latest?.conclusion})`);
    if (retry === 0) process.stdout.write(`Waiting for PR #${pr} CI at ${build.head_sha}\n`);
    await sleep(30000);
  }
}

/** Check approval rules even on a rerun, before touching Cloudflare. */
export async function approvedRevision() {
  await checkProtection();
  return review();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await checkProtection();
  const result = await review(github, !process.env.PR_NUMBER);
  if (result)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `pr=${result.pr}\nartifact=${result.artifact}\nci=${result.ci}\n`,
    );
}
