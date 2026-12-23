import { Buffer } from 'node:buffer';
import { createHmac, sign, timingSafeEqual } from 'node:crypto';
import { latestRun, ownerLabel, passed, reviewRun } from '../stack-review.mjs';

const repository = 'olveryu/WerewolfGameJudge';
const repositoryId = 1128220786;
const base = `repos/${repository}`;

async function api(path, token, body, headers) {
  const response = await fetch(`https://api.github.com/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'User-Agent': 'wwgj-preview-router',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw new Error(`GitHub ${path}: HTTP ${response.status}`);
  if (headers) headers.link = response.headers.get('link');
  return response.status === 204 || response.status === 202 ? null : response.json();
}

function appToken(env) {
  if (!env.APP_ID || !env.APP_PRIVATE_KEY) throw new Error('Missing GitHub App configuration');
  const now = Math.floor(Date.now() / 1000);
  const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
  const claims = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iss: env.APP_ID, iat: now - 60, exp: now + 480 })}`;
  const signature = sign('RSA-SHA256', Buffer.from(claims), env.APP_PRIVATE_KEY);
  return `${claims}.${signature.toString('base64url')}`;
}

async function installationToken(env, installation) {
  if (!Number.isSafeInteger(installation)) throw new Error('Missing installation');
  const { token } = await api(`app/installations/${installation}/access_tokens`, appToken(env), {
    repository_ids: [repositoryId],
    permissions: { actions: env.MODE === 'live' ? 'write' : 'read', pull_requests: 'read' },
  });
  if (!token) throw new Error('GitHub did not issue an installation token');
  return token;
}

/** Ignore unrelated events before requesting any installation credentials. */
export function candidate(type, payload) {
  if (payload.repository?.id !== repositoryId || payload.repository.full_name !== repository)
    return null;
  if (type === 'pull_request') {
    const pull = payload.pull_request;
    if (pull?.base.ref !== 'main' || !Number.isSafeInteger(pull.number)) return null;
    if (
      (payload.action === 'unlabeled' && payload.label?.name === 'full-stack-preview') ||
      (payload.action === 'closed' &&
        pull.labels.some((label) => label.name === 'full-stack-preview'))
    )
      return { operation: 'cleanup', pr: String(pull.number) };
    return null;
  }
  const run = payload.workflow_run;
  if (
    type !== 'workflow_run' ||
    payload.action !== 'completed' ||
    run?.event !== 'pull_request' ||
    !(
      run.conclusion === 'success' ||
      (run.path === '.github/workflows/ci-pr.yml' && run.conclusion === 'failure')
    ) ||
    !run.head_repository?.id
  )
    return null;
  const title =
    run.path === '.github/workflows/ci-pr.yml'
      ? /^PR #([1-9]\d*) · /.exec(run.display_title)
      : run.path === '.github/workflows/preview-build.yml' &&
        /^Build full-stack PR #([1-9]\d*)$/.exec(run.display_title);
  if (!title || !Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt))
    return null;
  const fork =
    run.path === '.github/workflows/ci-pr.yml' && run.head_repository.id !== repositoryId;
  return {
    operation: fork ? 'fork' : 'stack',
    pr: title[1],
    run_id: String(run.id),
    attempt: String(run.run_attempt),
    sha: run.head_sha,
  };
}

/** Recheck the current PR even for signed deliveries: events can arrive out of order. */
export async function eligible(inputs, run, read) {
  if (inputs.operation === 'cleanup') return true;
  const pull = await read(`pulls/${inputs.pr}`);
  if (inputs.operation === 'cache') return pull.state === 'closed';
  if (
    pull.state !== 'open' ||
    pull.base.ref !== 'main' ||
    pull.head.sha !== run.head_sha ||
    pull.head.repo?.id !== run.head_repository.id ||
    pull.head.ref !== run.head_branch
  )
    return false;
  if (inputs.operation === 'fork') {
    const latest = await latestRun(read, 'ci-pr.yml', run, inputs.pr);
    return (
      latest?.id === run.id &&
      latest.run_attempt === run.run_attempt &&
      passed(read, latest, 'fork')
    );
  }
  return (await reviewRun(read, true, run)) || false;
}

async function enqueue(env, inputs, installation, key, pair) {
  const id = env.DELIVERIES.idFromName(`${env.MODE}:${inputs.operation}:${inputs.pr}:${key}`);
  const response = await env.DELIVERIES.get(id).fetch('https://delivery.internal/', {
    method: 'POST',
    body: JSON.stringify({ inputs, installation, mode: env.MODE, pair }),
  });
  if (!response.ok)
    throw new Error(`Cannot persist ${inputs.operation} for #${inputs.pr}: ${response.status}`);
}

function revisionPair(decision) {
  return `${decision.ci}:${decision.build}-${decision.buildAttempt}:${decision.labelId}`;
}

async function matchingDispatches(read, path, inputs) {
  const title = `Preview · ${inputs.operation} PR #${inputs.pr} · ${inputs.run_id}-${inputs.attempt}`;
  const history = await read(`${path}/runs?event=workflow_dispatch&branch=main&per_page=100`);
  return history.workflow_runs
    .filter((item) => item.display_title === title)
    .map((item) => item.id);
}

/** Serialize the durable receipt, not GitHub network I/O. */
export class Delivery {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    const receipt = await request.json();
    return this.state.blockConcurrencyWhile(async () => {
      const { storage } = this.state;
      const previous = await storage.get('receipt');
      if (previous) {
        // A source event can finish before its independent pair alarm fails.
        // Replay the join; only a failed child receipt can be rearmed.
        if (
          previous.failed ||
          (previous.done && receipt.inputs.operation === 'stack' && !receipt.pair)
        ) {
          await storage.transaction(async (tx) => {
            await tx.put('receipt', previous.failed ? { ...previous, failed: false } : receipt);
            await tx.setAlarm(Date.now());
          });
        }
        return new Response('duplicate');
      }
      await storage.transaction(async (tx) => {
        await tx.put('receipt', receipt);
        await tx.setAlarm(Date.now());
      });
      return new Response('accepted', { status: 202 });
    });
  }

  async alarm({ retryCount } = {}) {
    const { storage } = this.state;
    const receipt = await storage.get('receipt');
    if (!receipt || receipt.done || receipt.failed) return storage.deleteAll();
    if (retryCount === 6) {
      await storage.transaction(async (tx) => {
        await tx.put('receipt', { ...receipt, failed: true });
        await tx.setAlarm(Date.now() + 7 * 86400000);
      });
      throw new Error(
        `Redeliver ${receipt.inputs.operation} PR #${receipt.inputs.pr}: retries exhausted`,
      );
    }
    const { inputs, installation, mode } = receipt;
    if (mode !== this.env.MODE) return storage.deleteAll();
    const token = await installationToken(this.env, installation);
    const read = (path) => api(`${base}/${path}`, token);
    const run = inputs.sha ? await read(`actions/runs/${inputs.run_id}`) : null;
    const current =
      !inputs.sha ||
      (String(run.id) === inputs.run_id &&
        String(run.run_attempt) === inputs.attempt &&
        run.head_sha === inputs.sha);
    const decision = current && (await eligible(inputs, run, read));
    if (decision && inputs.operation === 'stack' && !receipt.pair) {
      // Either completion can observe the ready pair first, even within one second.
      const pair = revisionPair(decision);
      await enqueue(
        this.env,
        { ...inputs, run_id: decision.build, attempt: decision.buildAttempt },
        installation,
        `pair:${pair}`,
        pair,
      );
    } else if (decision && (!receipt.pair || receipt.pair === revisionPair(decision))) {
      if (mode === 'live') {
        const cache = inputs.operation === 'cache';
        const path = `actions/workflows/${cache ? 'cleanup-caches' : 'fork-preview'}.yml`;
        // A CI rerun may reuse a standalone build. Its older dispatch has the
        // same title, so record existing run IDs on this pair before sending.
        const matching =
          run && (receipt.pair || receipt.started)
            ? await matchingDispatches(read, path, inputs)
            : [];
        const before = receipt.before ?? matching;
        const accepted = receipt.started && matching.some((id) => !before.includes(id));
        if (!accepted) {
          await storage.put('receipt', { ...receipt, started: true, before });
          await api(`${base}/${path}/dispatches`, token, {
            ref: 'main',
            inputs: cache ? { pr: inputs.pr } : inputs,
          });
        }
      } else if (mode !== 'observe') throw new Error('Invalid router mode');
      process.stdout.write(`${mode} ${inputs.operation} PR #${inputs.pr}\n`);
    }
    await storage.transaction(async (tx) => {
      await tx.put('receipt', { done: true });
      await tx.setAlarm(Date.now() + 7 * 86400000);
    });
  }
}

async function recoverDeliveries(env, since) {
  const token = appToken(env);
  const seen = new Set();
  let path = 'app/hook/deliveries?per_page=100';
  while (path) {
    const headers = {};
    const deliveries = await api(path, token, undefined, headers);
    for (const item of deliveries) {
      if (Date.parse(item.delivered_at) < since) return;
      if (seen.has(item.guid)) continue;
      seen.add(item.guid);
      if (
        !item.redelivery &&
        item.status !== 'OK' &&
        item.status !== 'Pending' &&
        ['workflow_run', 'pull_request'].includes(item.event)
      )
        await api(`app/hook/deliveries/${item.id}/attempts`, token, {});
    }
    path = headers.link?.match(
      /<https:\/\/api\.github\.com\/(app\/hook\/deliveries\?[^>]+)>; rel="next"/,
    )?.[1];
  }
}

async function needsRepair({ pr, pending, live }, read) {
  if (!/^[1-9]\d*$/.test(pr)) throw new Error('Invalid registry PR');
  if (pending || !(await ownerLabel(pr, await read(`pulls/${pr}`), read))) return true;
  for (let page = 1; ; page++) {
    const comments = await read(`issues/${pr}/comments?per_page=100&page=${page}`);
    if (
      comments.some(
        (comment) =>
          comment.user.login === 'github-actions[bot]' &&
          comment.body.startsWith(`<!-- wwgj-full-stack:${live} -->`),
      )
    )
      return false;
    if (comments.length < 100) return true;
  }
}

async function sweep(env, installation, read, hour) {
  const response = await env.STATUS.fetch('https://status.internal/pending');
  if (!response.ok) throw new Error(`Preview status: HTTP ${response.status}`);
  const rows = await response.json();
  const checks = await Promise.allSettled(rows.map((row) => needsRepair(row, read)));
  const index = checks.findIndex((result) => result.status === 'fulfilled' && result.value);
  if (index !== -1)
    await enqueue(env, { operation: 'cleanup', pr: rows[index].pr }, installation, hour);
  const errors = checks.filter((result) => result.status === 'rejected');
  if (errors.length)
    throw new AggregateError(
      errors.map((result) => result.reason),
      'Cannot verify active previews',
    );
}

async function caches(env, installation, read, hour) {
  const refs = new Set();
  for (let page = 1; ; page++) {
    const { actions_caches: entries } = await read(`actions/caches?per_page=100&page=${page}`);
    for (const entry of entries) {
      const pr = /^refs\/pull\/([1-9]\d*)\/merge$/.exec(entry.ref)?.[1];
      if (pr) refs.add(pr);
    }
    if (entries.length < 100) break;
  }
  for (const pr of refs) await enqueue(env, { operation: 'cache', pr }, installation, hour);
}

export default {
  async scheduled(event, env) {
    const installation = Number(env.INSTALLATION_ID);
    const token = await installationToken(env, installation);
    const read = (path) => api(`${base}/${path}`, token);
    const hour = Math.floor(event.scheduledTime / 3600000);
    const results = await Promise.allSettled([
      sweep(env, installation, read, hour),
      caches(env, installation, read, hour),
      env.MODE === 'live' && recoverDeliveries(env, event.scheduledTime - 3 * 3600000),
    ]);
    const errors = results.filter((result) => result.status === 'rejected');
    if (errors.length)
      throw new AggregateError(
        errors.map((result) => result.reason),
        'Hourly preview maintenance failed',
      );
  },
  async fetch(request, env) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/github')
      return new Response(null, { status: 404 });
    if (!env.WEBHOOK_SECRET) return new Response('Not configured', { status: 503 });
    const signature = request.headers.get('x-hub-signature-256');
    const body = Buffer.from(await request.arrayBuffer());
    const digest = createHmac('sha256', env.WEBHOOK_SECRET).update(body).digest();
    if (
      !/^sha256=[0-9a-f]{64}$/.test(signature) ||
      !timingSafeEqual(digest, Buffer.from(signature.slice(7), 'hex'))
    )
      return new Response(null, { status: 401 });
    const type = request.headers.get('x-github-event');
    if (type === 'ping') return new Response('pong');
    const payload = JSON.parse(body.toString());
    if (
      type === 'installation' &&
      payload.action === 'created' &&
      payload.repositories?.some((repo) => repo.id === repositoryId)
    ) {
      const token = await installationToken(env, payload.installation.id);
      await api(`${base}/actions/workflows/ci-pr.yml`, token);
      return new Response(`verified ${env.MODE}`);
    }
    const inputs = candidate(type, payload);
    if (!inputs) return new Response(null, { status: 204 });
    const key = inputs.sha
      ? `${inputs.run_id}:${inputs.attempt}:${inputs.sha}`
      : digest.toString('hex');
    const operations = inputs.operation === 'fork' ? ['fork', 'stack'] : [inputs.operation];
    await Promise.all(
      operations.map((operation) =>
        enqueue(env, { ...inputs, operation }, payload.installation.id, key),
      ),
    );
    return new Response('accepted', { status: 202 });
  },
};
