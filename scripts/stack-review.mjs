import { appendFileSync, readFileSync } from 'node:fs';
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
  if (response.status === 202 && method === 'POST' && path.endsWith('/cancel')) return;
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

/** A removal/re-add or close/reopen must invalidate even an approval still waiting on GitHub. */
export async function sessionKey(pr, pull, read = github) {
  let epoch;
  for (let page = 1; ; page++) {
    const events = await read(`issues/${pr}/events?per_page=100&page=${page}`);
    for (const event of events) {
      if (
        ['closed', 'reopened'].includes(event.event) ||
        (['labeled', 'unlabeled'].includes(event.event) &&
          event.label?.name === 'full-stack-preview')
      ) {
        epoch = event;
      }
    }
    if (events.length < 100) break;
  }
  if (!Number.isSafeInteger(epoch?.id) || !['labeled', 'reopened'].includes(epoch.event))
    throw new Error(`Cannot verify current full-stack request for PR #${pr}`);
  return [pr, pull.head.repo.id, pull.user.id, epoch.id, pull.head.ref].join(':');
}

/** Only the listed author of a personal fork can receive a continuing grant. */
export function trustedFork(pull) {
  const ids = JSON.parse(process.env.TRUSTED_FORK_USER_IDS ?? '[]');
  if (!Array.isArray(ids) || !ids.every((id) => Number.isSafeInteger(id) && id > 0))
    throw new Error('TRUSTED_FORK_USER_IDS must be a JSON array of numeric user IDs');
  return (
    pull.head.repo.id !== pull.base.repo.id &&
    pull.user.id === pull.head.repo.owner?.id &&
    ids.includes(pull.user.id)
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

async function latestRun(read, workflow, event) {
  const { workflow_runs: runs, total_count: count } = await read(
    `actions/workflows/${workflow}/runs?event=pull_request&head_sha=${event.head_sha}&per_page=100`,
  );
  if (count !== runs.length)
    throw new Error(`Incomplete ${workflow} history for ${event.head_sha}`);
  return runs
    .filter(
      (run) =>
        run.path === `.github/workflows/${workflow}` &&
        run.event === 'pull_request' &&
        run.head_repository?.id === event.head_repository.id &&
        run.head_branch === event.head_branch &&
        run.head_sha === event.head_sha &&
        (workflow === 'ci-pr.yml' || /^Build full-stack PR #[1-9]\d*$/.test(run.display_title)),
    )
    .sort((a, b) => b.run_number - a.run_number)[0];
}

function superseded(reason) {
  process.stdout.write(`::notice::Full-stack preview superseded: ${reason}\n`);
  return null;
}

/** Only the later completion requests approval, regardless of which workflow finished first. */
export async function review(read = github, identify = false) {
  const { workflow_run: event } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  if (
    event.event !== 'pull_request' ||
    event.conclusion !== 'success' ||
    !event.head_repository?.id ||
    !/^[a-f0-9]{40}$/.test(event.head_sha)
  )
    throw new Error('Unexpected preview event');
  const [build, latest] = await Promise.all([
    latestRun(read, 'preview-build.yml', event),
    latestRun(read, 'ci-pr.yml', event),
  ]);
  if (build?.conclusion !== 'success' || latest?.conclusion !== 'success') {
    if (identify) return null;
    throw new Error('CI and preview build must both still be successful');
  }
  const [last] = [build, latest].sort(
    (a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id,
  );
  if (last.id !== event.id || last.run_attempt !== event.run_attempt) {
    if (identify) return null;
    return superseded(`newer CI or build for ${event.head_sha}`);
  }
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
  const pull = await read(`pulls/${pr}`);
  if (!requested(pull) || pull.head.sha !== build.head_sha)
    return superseded(`PR #${pr} no longer requests ${build.head_sha}`);
  if (pull.head.repo?.id !== build.head_repository.id || pull.head.ref !== build.head_branch) {
    throw new Error(`PR #${pr} is no longer requested at ${build.head_sha}`);
  }
  const ci = `${latest.id}-${latest.run_attempt}`;
  const owner = pull.base.repo.owner.id;
  const automatic =
    Number.isSafeInteger(owner) &&
    owner === pull.user.id &&
    pull.head.repo.id === pull.base.repo.id &&
    latest.actor?.id === owner &&
    build.actor?.id === owner;
  if (!identify && process.env.PREVIEW_AUTOMATIC !== String(automatic))
    throw new Error(`Full-stack approval route changed for PR #${pr}; rerun the preview build`);
  if (
    !identify &&
    (process.env.PR_NUMBER !== pr ||
      process.env.BUILD_ID !== String(build.id) ||
      process.env.ARTIFACT_ID !== artifact ||
      process.env.CI_REVISION !== ci)
  )
    throw new Error('Approved CI attempt or preview artifact changed');
  const session = await sessionKey(pr, pull, read);
  if (!identify && session !== process.env.PREVIEW_SESSION)
    return superseded(`PR #${pr} request changed`);
  const trusted = trustedFork(pull);
  const reusable =
    trusted &&
    [owner, pull.user.id].includes(latest.actor?.id) &&
    [owner, pull.user.id].includes(build.actor?.id);
  return {
    pr,
    artifact,
    ci,
    build: String(build.id),
    sha: build.head_sha,
    automatic,
    session,
    trusted,
    reusable,
  };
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
      `pr=${result.pr}\nartifact=${result.artifact}\nci=${result.ci}\nbuild=${result.build}\nautomatic=${result.automatic}\nsession=${result.session}\nreusable=${result.reusable}\n`,
    );
}
