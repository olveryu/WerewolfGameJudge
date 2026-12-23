import { Buffer } from 'node:buffer';
import { createHmac, sign, timingSafeEqual } from 'node:crypto';
import { reviewRun } from '../stack-review.mjs';

const repository = 'olveryu/WerewolfGameJudge';
const repositoryId = 1128220786;
const base = `repos/${repository}`;

async function api(path, token, body) {
  const response = await fetch(`https://api.github.com/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'User-Agent': 'wwgj-preview-router',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw new Error(`GitHub ${path}: HTTP ${response.status}`);
  return response.status === 204 ? null : response.json();
}

async function installationToken(env, installation) {
  if (!Number.isSafeInteger(installation) || !env.APP_ID || !env.APP_PRIVATE_KEY)
    throw new Error('Missing GitHub App configuration');
  const now = Math.floor(Date.now() / 1000);
  const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
  const claims = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iss: env.APP_ID, iat: now - 60, exp: now + 480 })}`;
  const signature = sign('RSA-SHA256', Buffer.from(claims), env.APP_PRIVATE_KEY);
  const { token } = await api(
    `app/installations/${installation}/access_tokens`,
    `${claims}.${signature.toString('base64url')}`,
    {
      repository_ids: [repositoryId],
      permissions: { actions: env.MODE === 'live' ? 'write' : 'read', pull_requests: 'read' },
    },
  );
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
    run.conclusion !== 'success' ||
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
  if (
    pull.state !== 'open' ||
    pull.base.ref !== 'main' ||
    pull.head.sha !== run.head_sha ||
    pull.head.repo?.id !== run.head_repository.id ||
    pull.head.ref !== run.head_branch
  )
    return false;
  if (run.path === '.github/workflows/ci-pr.yml' && pull.head.repo.id !== repositoryId) return true;
  return Boolean(await reviewRun(read, true, run));
}

/** Serialize redeliveries for the same signed payload, independent of mutable HTTP headers. */
export class Delivery {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    const { inputs, run, installation } = await request.json();
    return this.state.blockConcurrencyWhile(async () => {
      const { storage } = this.state;
      if (await storage.get('sent')) return new Response('duplicate');
      const token = await installationToken(this.env, installation);
      const read = (path) => api(`${base}/${path}`, token);
      if (!(await eligible(inputs, run, read))) return new Response('not eligible');
      if (this.env.MODE === 'observe')
        return new Response(`observe ${inputs.operation} PR #${inputs.pr}`);
      if (this.env.MODE !== 'live') throw new Error('Invalid router mode');
      await api(`${base}/actions/workflows/fork-preview.yml/dispatches`, token, {
        ref: 'main',
        inputs,
      });
      await storage.setAlarm(Date.now() + 7 * 86400000);
      await storage.put('sent', true);
      return new Response('dispatched');
    });
  }

  async alarm() {
    await this.state.storage.deleteAll();
  }
}

export default {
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
    const id = env.DELIVERIES.idFromName(digest.toString('hex'));
    return env.DELIVERIES.get(id).fetch('https://delivery.internal/', {
      method: 'POST',
      body: JSON.stringify({
        inputs,
        run: payload.workflow_run,
        installation: payload.installation.id,
      }),
    });
  },
};
