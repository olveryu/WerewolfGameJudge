import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  appendFileSync,
  copyFileSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

import { approvedRevision, github, requested } from './stack-review.mjs';

const registration = /^wwgj-pr-([1-9]\d*)-([1-9]\d*)-([1-9]\d*)$/;
const marker = '<!-- wwgj-full-stack:';

async function cloud(path, method = 'GET', body, allowMissing = false) {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/${path}`,
    {
      method,
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    },
  );
  if (allowMissing && response.status === 404) return null;
  if (response.status === 204) return true;
  const data = await response.json();
  if (!response.ok || !data.success)
    throw new Error(
      `Cloudflare ${method} ${path}: ${response.status} (${data.errors.map((e) => `${e.code}: ${e.message}`).join(', ')})`,
    );
  return data.result;
}

async function publication(pr) {
  const matches = [];
  for (let page = 1; ; page++) {
    const comments = await github(`issues/${pr}/comments?per_page=100&page=${page}`);
    matches.push(
      ...comments.filter(
        (c) => c.user.login === 'github-actions[bot]' && c.body.startsWith(marker),
      ),
    );
    if (comments.length < 100) break;
  }
  if (matches.length > 1) throw new Error(`Ambiguous preview pointer on PR #${pr}`);
  return matches[0];
}

/** D1 is created first and removed last. Require a matching trusted deployment run as well as the reserved name. */
export async function inventory(read = github, api = cloud) {
  const all = await api('d1/database?per_page=100');
  const stacks = [];
  for (const db of all) {
    const match = registration.exec(db.name);
    if (!match) continue;
    const [, pr, run, attempt] = match;
    const deploy = await read(`actions/runs/${run}`);
    if (
      deploy.path !== '.github/workflows/full-stack-preview.yml' ||
      deploy.event !== 'workflow_run' ||
      deploy.display_title !== `Build full-stack PR #${pr}` ||
      deploy.run_attempt < Number(attempt) ||
      !/^[a-f0-9-]{36}$/.test(db.uuid)
    ) {
      throw new Error(`Unverified preview registration ${db.name}`);
    }
    stacks.push({ name: db.name, uuid: db.uuid, pr });
  }
  return { stacks, total: all.length };
}

/** Bound simultaneous PRs independently of staging capacity. */
export function checkCapacity({ stacks, total }, pr) {
  if (total >= 10 || new Set([...stacks.map((s) => s.pr), pr]).size > 3)
    throw new Error(
      `No preview capacity: ${total}/10 databases, maximum three PRs including #${pr}`,
    );
}

async function retire({ name, uuid, pr }) {
  if (registration.exec(name)?.[1] !== pr || !/^[a-f0-9-]{36}$/.test(uuid))
    throw new Error('Invalid retirement target');
  process.stdout.write(`Retiring ${name}\n`);
  for (const worker of [`${name}-web`, name]) {
    await cloud(`workers/scripts/${worker}?force=true`, 'DELETE', undefined, true);
  }
  const bucket = `r2/buckets/${name}`;
  if (await cloud(bucket, 'GET', undefined, true)) {
    const transition = { condition: { type: 'Age', maxAge: 86400 } };
    await cloud(`${bucket}/lifecycle`, 'PUT', {
      rules: [
        {
          id: 'retire',
          enabled: true,
          conditions: { prefix: '' },
          deleteObjectsTransition: transition,
          abortMultipartUploadsTransition: transition,
        },
      ],
    });
    await cloud(bucket, 'DELETE', undefined, true);
  }
  await cloud(`d1/database/${uuid}`, 'DELETE', undefined, true);
}

async function collect(stacks) {
  const failures = [];
  for (const stack of stacks) {
    try {
      const pull = await github(`pulls/${stack.pr}`);
      const comment = await publication(stack.pr);
      if (requested(pull) && comment?.body.startsWith(`${marker}${stack.name} -->`)) continue;
      await retire(stack);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length)
    throw new AggregateError(
      failures,
      'Preview retirement incomplete; hourly sweep retries registered resources',
    );
}

export function bindSite(origin) {
  const placeholder = 'https://preview-api.invalid';
  const directory = 'dist/assets';
  let bound = false;
  for (const file of readdirSync(directory).filter((file) => file.endsWith('.js'))) {
    const path = join(directory, file);
    const source = readFileSync(path, 'utf8');
    if (!source.includes(placeholder)) continue;
    writeFileSync(path, source.replaceAll(placeholder, origin));
    bound = true;
  }
  if (!bound) throw new Error('Preview client has no isolated API placeholder');
  const html = readFileSync('dist/index.html', 'utf8');
  const listing = /<script type="application\/json" id="boot-assets">([^<]*)<\/script>/.exec(html);
  if (!listing) throw new Error('Missing preview boot assets');
  const manifest = JSON.parse(listing[1]);
  for (const entry of manifest.files) {
    if (!/^\/?assets\/[\w.-]+\.js$/.test(entry.url))
      throw new Error('Unexpected preview asset URL');
    const bytes = readFileSync(join('dist', entry.url));
    entry.decodedBytes = bytes.length;
    entry.bytes = gzipSync(bytes).length;
  }
  writeFileSync(
    'dist/index.html',
    html.replace(listing[1], () => JSON.stringify(manifest)),
  );
  execFileSync(process.execPath, ['packages/web/scripts/check-boot-assets.mjs', 'dist']);
  rmSync('dist/_redirects');
}

/** Only trusted configuration selects bindings. Never bundle, install or run code from the artifact here. */
export function workerConfig(name, uuid) {
  if (!registration.test(name)) throw new Error('Not a preview Worker');
  return {
    name,
    main: 'api.mjs',
    compatibility_date: '2026-10-01',
    compatibility_flags: ['nodejs_compat'],
    workers_dev: true,
    vars: { ENVIRONMENT: 'preview', SENTRY_DSN: '', CLOUDFLARE_WORKER_SCRIPT_NAME: name },
    version_metadata: { binding: 'CF_VERSION_METADATA' },
    d1_databases: [{ binding: 'DB', database_name: name, database_id: uuid }],
    r2_buckets: ['AVATARS', 'GAME_MEDIA'].map((binding) => ({ binding, bucket_name: name })),
    durable_objects: { bindings: [{ name: 'GAME_ROOM', class_name: 'GameRoom' }] },
    migrations: [{ tag: 'v1', new_sqlite_classes: ['GameRoom'] }],
    analytics_engine_datasets: ['REQUEST_TRAFFIC', 'LOAD_TIMING', 'AI_USAGE'].map((binding) => ({
      binding,
      dataset: `preview_${binding.toLowerCase()}`,
    })),
    ratelimits: [
      'ROOM_LOOKUP_LIMITER',
      'ANONYMOUS_SIGNUP_LIMITER',
      'WORD_SUBMISSION_LIMITER',
      'AI_ASSISTANT_LIMITER',
    ].map((binding, i) => ({
      name: binding,
      namespace_id: String(9101 + i),
      simple: { limit: [30, 20, 30, 10][i], period: 60 },
    })),
  };
}

async function provision(stack, domain) {
  const { name, uuid } = stack;
  const source = join(process.env.RUNNER_TEMP, 'stack');
  const migrations = join(source, 'migrations');
  const files = readdirSync(migrations).sort();
  if (
    !files.length ||
    files.some(
      (file) => !/^\d+_[\w-]+\.sql$/.test(file) || !lstatSync(join(migrations, file)).isFile(),
    ) ||
    !lstatSync(join(source, 'api.mjs')).isFile() ||
    !lstatSync(join(source, 'words.sql')).isFile() ||
    !lstatSync(join(source, 'words.sql')).size
  )
    throw new Error('Invalid SQL or Worker artifact');
  const api = `https://${name}.${domain}.workers.dev`;
  const site = `https://${name}-web.${domain}.workers.dev`;
  bindSite(api);
  const dir = mkdtempSync(join(process.env.RUNNER_TEMP, 'publish-'));
  try {
    const wrangler = resolve('node_modules/.bin/wrangler');
    const run = (...args) =>
      execFileSync(wrangler, args, {
        cwd: dir,
        stdio: 'inherit',
        timeout: 600000,
        env: {
          PATH: process.env.PATH,
          HOME: dir,
          CI: 'true',
          CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
          CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
        },
      });
    copyFileSync(join(source, 'api.mjs'), join(dir, 'api.mjs'));
    writeFileSync(join(dir, 'api.json'), JSON.stringify(workerConfig(name, uuid)));
    writeFileSync(
      join(dir, 'secrets.json'),
      JSON.stringify({
        JWT_SECRET: randomBytes(48).toString('hex'),
        ADMIN_PASSWORD: randomBytes(48).toString('hex'),
      }),
      { mode: 0o600 },
    );
    for (const file of files) process.stdout.write(`Staging ${file}\n`);
    writeFileSync(
      join(dir, 'schema.sql'),
      files.map((file) => readFileSync(join(migrations, file), 'utf8')).join('\n'),
    );
    copyFileSync(join(source, 'words.sql'), join(dir, 'words.sql'));
    for (const file of ['schema.sql', 'words.sql']) {
      run('d1', 'execute', name, '--remote', '--config', 'api.json', '--file', file, '--yes');
      rmSync(join(dir, file));
    }
    await cloud('r2/buckets', 'POST', { name });
    run('deploy', '--config', 'api.json', '--no-bundle', '--secrets-file', 'secrets.json');
    writeFileSync(
      join(dir, 'web.json'),
      JSON.stringify({
        name: `${name}-web`,
        workers_dev: true,
        compatibility_date: '2026-10-01',
        assets: { directory: resolve('dist'), not_found_handling: 'single-page-application' },
      }),
    );
    run('deploy', '--config', 'web.json');
    await smoke(api, site);
    return site;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function smoke(api, site) {
  for (let i = 0; i < 12; i++) {
    const options = { redirect: 'error', signal: AbortSignal.timeout(10000) };
    const [health, home] = await Promise.all([
      fetch(`${api}/health`, options),
      fetch(site, options),
    ]);
    if (
      health.ok &&
      home.ok &&
      (await health.json()).status === 'ok' &&
      (await home.text()) === readFileSync('dist/index.html', 'utf8')
    ) {
      const response = await fetch(`${api}/auth/anonymous`, { ...options, method: 'POST' });
      if (response.ok && (await response.json()).user?.is_anonymous === true) return;
      throw new Error(`Preview anonymous sign-in failed: HTTP ${response.status}`);
    }
    await sleep(5000);
  }
  throw new Error(`Preview smoke failed: ${site}`);
}

/** Once publication starts a lost GitHub response is ambiguous; let the sweep reconcile it. */
export async function stage(stack, install, check, publish, discard) {
  let url;
  try {
    url = await install(stack);
    await check();
  } catch (error) {
    try {
      await discard(stack);
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        'Preview failed and candidate cleanup needs retry',
      );
    }
    throw error;
  }
  await publish(url);
  return url;
}

async function deploy(state) {
  const { pr, sha } = await approvedRevision();
  checkCapacity(state, pr);
  const name = `wwgj-pr-${pr}-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`;
  if (!registration.test(name)) throw new Error('Invalid preview name');
  const { subdomain } = await cloud('workers/subdomain');
  if (typeof subdomain !== 'string' || !/^[a-z0-9-]+$/.test(subdomain))
    throw new Error('Enable workers.dev for preview deployments');
  const comment = await publication(pr);
  const db = await cloud('d1/database', 'POST', { name });
  if (db.name !== name || !db.uuid) throw new Error('Cloudflare returned an unexpected database');
  const stack = { name, uuid: db.uuid, pr };
  const url = await stage(
    stack,
    (candidate) => provision(candidate, subdomain),
    approvedRevision,
    async (site) => {
      const body = `${marker}${name} -->\n全栈试玩（${sha}）：${site}\n\n独立临时数据库，仅用游客账号。新版发布或移除标签后数据会清空。`;
      if (comment) await github(`issues/comments/${comment.id}`, 'PATCH', { body });
      else await github(`issues/${pr}/comments`, 'POST', { body });
    },
    retire,
  );
  appendFileSync(process.env.GITHUB_OUTPUT, `url=${url}\n`);
  for (const old of state.stacks.filter((s) => s.pr === pr)) await retire(old);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (
    !process.env.CLOUDFLARE_API_TOKEN ||
    !/^[a-f0-9]{32}$/.test(process.env.CLOUDFLARE_ACCOUNT_ID) ||
    process.env.GITHUB_REF !== 'refs/heads/main'
  )
    throw new Error('Missing preview environment credentials or incorrect branch');
  const state = await inventory();
  if (process.argv[2] === 'cleanup') {
    if (process.env.GITHUB_EVENT_NAME === 'workflow_run')
      process.stdout.write('Cleanup inventory access verified\n');
    else await collect(state.stacks);
  } else if (process.argv[2] === 'publish') await deploy(state);
  else throw new Error('Expected cleanup or publish');
}
