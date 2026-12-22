import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { github, requested, sessionKey, trustedFork } from './stack-review.mjs';

/** Consume every push, including those whose CI was cancelled or failed. Never infer pushers from commit authors. */
export async function advanceApproval(registry, event, read = github) {
  const pr = String(event.number);
  const grant = await registry.approval(pr);
  if (!grant) return;
  const pull = event.pull_request;
  let next = null;
  if (
    event.action === 'synchronize' &&
    requested(pull) &&
    trustedFork(pull) &&
    [pull.user.id, pull.base.repo.owner.id].includes(event.sender?.id) &&
    event.before === grant.sha &&
    event.after === pull.head.sha &&
    /^[a-f0-9]{40}$/.test(event.after) &&
    grant.session === (await sessionKey(pr, pull, read))
  ) {
    const comparison = await read(`compare/${event.before}...${event.after}?per_page=1`);
    if (comparison.status === 'ahead' && comparison.merge_base_commit?.sha === event.before)
      next = event.after;
  }
  await registry.advance(pr, grant, next);
  process.stdout.write(
    `PR #${pr}: ${next ? `advanced approval to ${next}` : 'approval revoked'} (${event.action})\n`,
  );
}

/** Only cancel waiting full-stack requests, never an active deployment or an unrelated Pages review. */
export async function cancelObsolete(event, read = github) {
  const waiting = await read(
    'actions/workflows/fork-preview.yml/runs?event=workflow_run&status=waiting&per_page=100',
  );
  if (waiting.total_count !== waiting.workflow_runs.length)
    throw new Error('Incomplete waiting preview list');
  const prefix = `Publish full-stack PR #${event.number} at `;
  for (const run of waiting.workflow_runs) {
    const { jobs } = await read(`actions/runs/${run.id}/jobs?per_page=100`);
    const job = jobs.find((j) => j.name.startsWith(prefix) && j.status === 'waiting');
    if (!job) continue;
    const current = await read(`pulls/${event.number}`);
    if (requested(current) && job.name === prefix + current.head.sha) continue;
    const pending = await read(`actions/runs/${run.id}/pending_deployments`);
    if (pending.length !== 1 || pending[0].environment.name !== 'full-stack-preview') continue;
    if (jobs.some((j) => j.name.startsWith('Publish frontend') && j.status !== 'completed'))
      continue;
    await read(`actions/runs/${run.id}/cancel`, 'POST');
    process.stdout.write(
      `Cancelled obsolete full-stack request ${run.id} for PR #${event.number}\n`,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request_target')
    throw new Error('Expected a trusted PR event');
  await cancelObsolete(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')));
}
