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

import { advanceApproval } from './stack-approval.mjs';
import { publish, reconcile } from './stack-lifecycle.mjs';
import { openRegistry, registration } from './stack-registry.mjs';
import { approvedRevision } from './stack-review.mjs';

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

async function retire({ name, uuid, pr }) {
  if (registration.exec(name)?.[1] !== pr) throw new Error('Invalid retirement target');
  if (uuid === null) return;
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
  execFileSync(process.execPath, ['packages/web/scripts/check-boot-assets.mjs', 'dist']);
  rmSync('dist/_redirects');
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

/** Bind automatic deployment to the exact reviewed session and its current push cursor. */
export async function matchesGrant(registry, { pr, session, sha }) {
  const grant = registry && (await registry.approval(pr));
  return Boolean(grant && grant.session === session && grant.sha === sha);
}

async function deploy() {
  const revision = await approvedRevision();
  if (!revision) return;
  const { pr, sha, session } = revision;
  const name = `wwgj-pr-${pr}-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`;
  if (!registration.test(name)) throw new Error('Invalid preview name');
  const { subdomain } = await cloud('workers/subdomain');
  if (typeof subdomain !== 'string' || !/^[a-z0-9-]+$/.test(subdomain))
    throw new Error('Enable workers.dev for preview deployments');
  const registry = await openRegistry(cloud, pr);
  const reuse = process.env.REUSE_APPROVAL === 'true';
  async function authorized(current) {
    if (!current) return null;
    if (reuse && (!current.reusable || !(await matchesGrant(registry, current)))) {
      process.stdout.write(`::notice::PR #${pr} approval expired; request a new review\n`);
      return null;
    }
    return current;
  }
  if (!(await authorized(revision))) return;
  if (!reuse && !revision.automatic && revision.trusted) await registry.approve(pr, session, sha);
  const url = await publish(
    registry,
    { name, pr, sha },
    (candidate) => provision(candidate, subdomain),
    async () => authorized(await approvedRevision()),
  );
  if (!url) return;
  appendFileSync(process.env.GITHUB_OUTPUT, `url=${url}\n`);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Published PR #${pr} (${sha}): ${url}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const operation = process.argv[2];
  if (!['preflight', 'cleanup', 'publish', 'advance'].includes(operation))
    throw new Error('Expected preflight, cleanup, publish or advance');
  if (process.env.GITHUB_REF !== 'refs/heads/main')
    throw new Error(`${operation}: preview operations require refs/heads/main`);
  if (!/^[a-f0-9]{32}$/.test(process.env.CLOUDFLARE_ACCOUNT_ID))
    throw new Error(`${operation}: missing or invalid CLOUDFLARE_ACCOUNT_ID`);
  if (!process.env.CLOUDFLARE_API_TOKEN?.trim()) {
    const source =
      operation === 'publish'
        ? 'CLOUDFLARE_PREVIEW_API_TOKEN in the selected deployment environment'
        : 'CLOUDFLARE_CLEANUP_API_TOKEN in full-stack-cleanup';
    throw new Error(`${operation}: missing ${source}`);
  }
  if (operation === 'advance') {
    if (process.env.GITHUB_EVENT_NAME !== 'pull_request_target')
      throw new Error('Expected a trusted PR event');
    const registry = await openRegistry(cloud);
    if (registry)
      await advanceApproval(
        registry,
        JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')),
      );
  } else if (operation === 'preflight') {
    await Promise.all(
      ['d1/database?per_page=100', 'workers/scripts', 'r2/buckets'].map((path) => cloud(path)),
    );
    const reuse =
      process.env.REUSABLE === 'true' &&
      (await matchesGrant(await openRegistry(cloud), {
        pr: process.env.PR_NUMBER,
        session: process.env.PREVIEW_SESSION,
        sha: process.env.APPROVED_SHA,
      }));
    appendFileSync(process.env.GITHUB_OUTPUT, `reuse=${reuse}\n`);
    process.stdout.write(
      'Cleanup: D1, Workers and R2 read access verified. Delete permissions are not tested.\n',
    );
  } else if (operation === 'cleanup') {
    const registry = await openRegistry(cloud);
    if (registry) await reconcile(registry, retire);
    else process.stdout.write('No preview registry; nothing to retire.\n');
  } else await deploy();
}
