import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

import { awaitNpmVersion, versionUrl } from './await-npm-version.mjs';
import { stillCurrent } from './production-head.mjs';

const name = 'werewolf-judge-cdn';
const work = '.frontend-assets';

export function releaseAssets(sha) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error(`Invalid GITHUB_SHA: ${sha}`);
  const version = `0.0.0-g${sha.slice(0, 8)}`;
  return {
    sha,
    version,
    spec: `${name}@${version}`,
    cdn: `https://cdn.npmmirror.com/packages/${name}/${version}/files`,
  };
}

function withWorkspace(action) {
  mkdirSync(work);
  try {
    action();
  } finally {
    rmSync(work, { recursive: true });
  }
}

function packAssets(version, source) {
  cpSync(source, `${work}/assets`, { recursive: true });
  const assets = readdirSync(`${work}/assets`, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`.slice(work.length + 1))
    .sort();
  if (!assets.length) throw new Error('No built assets to publish');
  writeFileSync(`${work}/index.js`, `module.exports = ${JSON.stringify({ version, assets })};\n`);
  writeFileSync(
    `${work}/README.md`,
    `# ${name}\n\nVersioned asset manifest for [WerewolfJudge](https://github.com/olveryu/WerewolfGameJudge).\n\n` +
      `Install with \`npm install ${name}\`. Use \`const { version, assets } = require('${name}')\` ` +
      'to enumerate relative paths for pre-caching. License: MIT.\n',
  );
  writeFileSync(
    `${work}/package.json`,
    JSON.stringify({
      name,
      version,
      description: 'Runtime asset loader and manifest for the WerewolfJudge web app',
      license: 'MIT',
      keywords: ['werewolf', 'assets', 'manifest', 'loader'],
      main: 'index.js',
      files: ['index.js', 'assets/', 'README.md'],
      repository: { type: 'git', url: 'https://github.com/olveryu/WerewolfGameJudge.git' },
    }),
  );
}

function npm(args, cwd = '.') {
  execFileSync('npm', args, { cwd, stdio: 'inherit' });
}

export async function stageAssets(
  { version, spec },
  { request = fetch, run = npm, wait = awaitNpmVersion, source = 'dist/assets' } = {},
) {
  const response = await request(versionUrl(name, version), {
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 200) {
    if ((await response.json()).version !== version)
      throw new Error(`Unexpected version for ${spec}`);
    process.stdout.write(`Reusing ${spec}\n`);
    return true;
  }
  await response.body?.cancel();
  if (response.status !== 404) throw new Error(`Checking ${spec}: HTTP ${response.status}`);
  withWorkspace(() => {
    packAssets(version, source);
    run(['publish', '--access', 'public', '--tag', 'candidate'], work);
  });
  await wait({ name, version });
  return false;
}

function restoreAssets({ spec }) {
  withWorkspace(() => {
    npm(['pack', spec, '--registry=https://registry.npmjs.org/', '--pack-destination', work]);
    const [file] = readdirSync(work);
    execFileSync('tar', ['xzf', `${work}/${file}`, '-C', work]);
    rmSync('dist/assets', { recursive: true });
    cpSync(`${work}/package/assets`, 'dist/assets', { recursive: true });
  });
  checkBootAssets();
}

function checkBootAssets() {
  execFileSync(process.execPath, ['packages/web/scripts/check-boot-assets.mjs', 'dist'], {
    stdio: 'inherit',
  });
}

/** Only the downloaded Pages HTML varies between deployments of one immutable release. */
export function configurePages(html, env) {
  function flag(name) {
    const value = env[name];
    if (value === undefined || value === '' || value === 'false') return false;
    if (value === 'true') return true;
    throw new Error(`${name} must be true or false`);
  }
  const defaults = 'data-main-api="false" data-public-maintenance="false"';
  if (html.split(defaults).length !== 2) throw new Error('Expected one default Pages switch pair');
  const api = flag('MAIN_SAME_ORIGIN_API');
  const status = flag('MAIN_PUBLIC_MAINTENANCE');
  return html.replace(defaults, `data-main-api="${api}" data-public-maintenance="${status}"`);
}

export async function syncMirror(
  { version, cdn },
  { request = fetch, sleep = delay, now = Date.now } = {},
) {
  const sync = `https://registry-direct.npmmirror.com/-/package/${name}/syncs`;
  const registry = `https://registry.npmmirror.com/${name}/${version}`;
  const deadline = now() + 900_000;
  let nextSync = now();
  async function probe(url, method = 'GET') {
    try {
      const response = await request(url, { method, signal: AbortSignal.timeout(30_000) });
      if (!response.ok) process.stderr.write(`${url}: HTTP ${response.status}\n`);
      if (response.ok && url !== `${cdn}/index.js`) return await response.json();
      await response.body?.cancel();
      return response.status === 200;
    } catch (error) {
      if (error.name !== 'TimeoutError' && !(error instanceof TypeError && error.cause))
        throw error;
      process.stderr.write(`${url}: ${error.message} (${error.cause?.message ?? error.name})\n`);
      return false;
    }
  }
  while (now() < deadline) {
    if (now() >= nextSync) {
      const task = await probe(sync, 'PUT');
      if (task) process.stdout.write(`npmmirror sync task: ${sync}/${task.id}\n`);
      nextSync = now() + 180_000;
    }
    const [metadata, available] = await Promise.all([probe(registry), probe(`${cdn}/index.js`)]);
    if (metadata.version === version && available) return;
    process.stdout.write(
      `Waiting for ${version}: registry=${metadata.version ?? 'missing'}, CDN=${available}\n`,
    );
    await sleep(5_000);
  }
  throw new Error(`Mirror unavailable after 15 minutes: ${registry}, ${cdn}/index.js`);
}

export function promoteAssets({ sha, spec }, { api, run = npm } = {}) {
  if (stillCurrent(sha, api)) run(['dist-tag', 'add', spec, 'latest']);
}

if (import.meta.main) {
  const release = releaseAssets(process.env.GITHUB_SHA);
  const output = (key, value) => appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  switch (process.argv[2]) {
    case 'resolve':
      output('cdn_base', release.cdn);
      break;
    case 'stage':
      output('already_published', await stageAssets(release));
      break;
    case 'sync':
      await syncMirror(release);
      break;
    case 'restore':
      restoreAssets(release);
      break;
    case 'pages': {
      const path = 'dist/index.html';
      writeFileSync(path, configurePages(readFileSync(path, 'utf8'), process.env));
      checkBootAssets();
      break;
    }
    case 'promote':
      promoteAssets(release);
      break;
    default:
      throw new Error('Expected resolve, stage, sync, restore, pages or promote');
  }
}
