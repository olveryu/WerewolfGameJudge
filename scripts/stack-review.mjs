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
  return response.status === 204 ? null : response.json();
}

/** A new unapproved commit does not retire a published revision. */
export function requested(pr) {
  return (
    pr.state === 'open' &&
    pr.base.ref === 'main' &&
    pr.labels.some(({ name }) => name === 'full-stack-preview')
  );
}

/** Only the latest owner label after the last close/reopen authorizes this PR. */
export async function ownerLabel(pr, pull, read = github) {
  if (!requested(pull)) return null;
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
  if (!Number.isSafeInteger(epoch?.id))
    throw new Error(`Cannot verify current full-stack request for PR #${pr}`);
  if (epoch.event !== 'labeled') return null;
  if (!Number.isSafeInteger(epoch.actor?.id) || !Number.isFinite(Date.parse(epoch.created_at)))
    throw new Error(`Incomplete label evidence for PR #${pr}`);
  return epoch.actor.id === pull.base.repo.owner.id ? epoch : null;
}

export async function latestRun(read, workflow, event, pr) {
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
        (workflow === 'ci-pr.yml'
          ? run.display_title?.startsWith(`PR #${pr} · `)
          : run.display_title === `Build full-stack PR #${pr}`),
    )
    .sort((a, b) => b.run_number - a.run_number)[0];
}

/** A failed optional job does not veto a different build. Never mix attempts. */
export async function passed(read, run, target) {
  if (!run || !['success', 'failure'].includes(run.conclusion)) return false;
  const { jobs, total_count: count } = await read(
    `actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`,
  );
  if (count !== jobs.length) throw new Error(`Incomplete job evidence for ${run.id}`);
  const required = ['ci-gate'];
  if (target === 'fork') required.push('fork-preview-build');
  if (target === 'stack') required.push('full-stack-build / build');
  return required.every((name) => {
    const matches = jobs.filter((job) => job.name === name);
    return matches.length === 1 && matches[0].conclusion === 'success';
  });
}

function superseded(reason) {
  process.stdout.write(`::notice::Full-stack preview superseded: ${reason}\n`);
  return null;
}

/** A labeled push builds in CI. A later label addition builds only the missing preview. */
export async function review(read = github, identify = false) {
  const { inputs } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  if (!['fork', 'stack'].includes(inputs?.operation) || !/^[1-9]\d*$/.test(inputs.run_id))
    throw new Error('Invalid preview dispatch');
  const event = await read(`actions/runs/${inputs.run_id}`);
  if (
    String(event.id) !== inputs.run_id ||
    String(event.run_attempt) !== inputs.attempt ||
    event.head_sha !== inputs.sha
  )
    return superseded('dispatch no longer matches run');
  const result = await reviewRun(read, identify, event);
  if (result && result.pr !== inputs.pr) throw new Error('Dispatch PR mismatch');
  return result;
}

/** Share the same run pairing rules between webhook filtering and publication. */
export async function reviewRun(read, identify, event) {
  if (
    !['.github/workflows/ci-pr.yml', '.github/workflows/preview-build.yml'].includes(event.path) ||
    event.event !== 'pull_request' ||
    !(
      event.conclusion === 'success' ||
      (event.path === '.github/workflows/ci-pr.yml' && event.conclusion === 'failure')
    ) ||
    !event.head_repository?.id ||
    !/^[a-f0-9]{40}$/.test(event.head_sha)
  )
    throw new Error('Unexpected preview event');
  const pr =
    event.path === '.github/workflows/ci-pr.yml'
      ? /^PR #([1-9]\d*) · /.exec(event.display_title)?.[1]
      : /^Build full-stack PR #([1-9]\d*)$/.exec(event.display_title)?.[1];
  if (!pr) return null;
  const pull = await read(`pulls/${pr}`);
  if (!requested(pull) || pull.head.sha !== event.head_sha)
    return superseded(`PR #${pr} no longer requests ${event.head_sha}`);
  if (pull.head.repo?.id !== event.head_repository.id || pull.head.ref !== event.head_branch)
    throw new Error(`PR #${pr} source does not match the preview run`);
  const label = await ownerLabel(pr, pull, read);
  if (!label) return superseded(`PR #${pr} needs the repository owner to apply full-stack-preview`);
  const [standalone, latest] = await Promise.all([
    latestRun(read, 'preview-build.yml', event, pr),
    latestRun(read, 'ci-pr.yml', event, pr),
  ]);
  const build =
    standalone &&
    (!latest ||
      standalone.created_at > latest.created_at ||
      (standalone.created_at === latest.created_at && standalone.id > latest.id))
      ? standalone
      : latest;
  if (
    (build !== latest && build?.conclusion !== 'success') ||
    !(await passed(read, latest, build === latest ? 'stack' : 'gate'))
  ) {
    if (identify) return null;
    throw new Error('CI and preview build must both still be successful');
  }
  if (!(Date.parse(build.created_at) >= Date.parse(label.created_at)))
    return superseded(`PR #${pr} build predates the current label`);
  const [last] = [build, latest].sort(
    (a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id,
  );
  if (last.id !== event.id || last.run_attempt !== event.run_attempt) {
    if (identify) return null;
    return superseded(`newer CI or build for ${event.head_sha}`);
  }
  const artifacts = [];
  for (let page = 1; ; page++) {
    const result = await read(
      `actions/runs/${build.id}/artifacts?per_page=100${page === 1 ? '' : `&page=${page}`}`,
    );
    artifacts.push(...result.artifacts);
    if (artifacts.length === result.total_count) break;
    if (result.artifacts.length !== 100 || artifacts.length > result.total_count)
      throw new Error(`Incomplete artifacts for ${build.id}`);
  }
  const matches = artifacts.filter(
    (a) => !a.expired && new RegExp(`^stack-[1-9][0-9]*-${build.run_attempt}$`).test(a.name),
  );
  if (matches.length !== 1) throw new Error('Expected exactly one current preview artifact');
  const artifact = String(matches[0].id);
  if (matches[0].name !== `stack-${pr}-${build.run_attempt}`)
    throw new Error('Build title does not match artifact');
  const ci = `${latest.id}-${latest.run_attempt}`;
  const actors = [pull.base.repo.owner.id, pull.user.id];
  for (const run of [latest, build]) {
    if (
      !Number.isSafeInteger(run.actor?.id) ||
      !actors.includes(run.actor.id) ||
      !actors.includes(run.triggering_actor?.id)
    )
      return superseded(`PR #${pr} run ${run.id} was not started by the author or owner`);
  }
  const labelId = String(label.id);
  if (!identify && labelId !== process.env.PREVIEW_LABEL_ID)
    return superseded(`PR #${pr} label changed`);
  if (
    !identify &&
    (process.env.PR_NUMBER !== pr ||
      process.env.BUILD_ID !== String(build.id) ||
      process.env.ARTIFACT_ID !== artifact ||
      process.env.CI_REVISION !== ci)
  )
    throw new Error('Approved CI attempt or preview artifact changed');
  return { pr, artifact, ci, build: String(build.id), sha: build.head_sha, labelId };
}

if (process.argv?.[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await review(github, !process.env.PR_NUMBER);
  if (result)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `pr=${result.pr}\nartifact=${result.artifact}\nci=${result.ci}\nbuild=${result.build}\nlabel_id=${result.labelId}\n`,
    );
}
