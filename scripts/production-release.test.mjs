import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';

import { needsUpload, reconcileMiniapp } from './deploy-miniapp.mjs';
import {
  configurePages,
  promoteAssets,
  releaseAssets,
  stageAssets,
  syncMirror,
} from './frontend-assets.mjs';

const sha = 'a1234567'.repeat(5);
const previous = 'b'.repeat(40);
const release = releaseAssets(sha);
const head = { object: { sha } };

it('switches Pages independently on one release without touching boot or CDN references', () => {
  const html = readFileSync('packages/web/index.html', 'utf8').replace(
    '</head>',
    `<script type="application/json" id="boot-assets">[{"url":"${release.cdn}/assets/main.js","size":42}]</script></head>`,
  );
  for (const [api, status] of [
    [false, false],
    [true, false],
    [true, true],
    [false, true],
    [false, false],
  ]) {
    const deployed = configurePages(html, {
      MAIN_SAME_ORIGIN_API: String(api),
      MAIN_PUBLIC_MAINTENANCE: String(status),
    });
    const pair = `data-main-api="${api}" data-public-maintenance="${status}"`;
    expect(deployed).toContain(pair);
    expect(deployed.replace(pair, 'data-main-api="false" data-public-maintenance="false"')).toBe(
      html,
    );
  }
  expect(configurePages(html, { MAIN_PUBLIC_MAINTENANCE: '' })).toBe(html);
  expect(() => configurePages(html, { MAIN_SAME_ORIGIN_API: 'TRUE' })).toThrow(
    /MAIN_SAME_ORIGIN_API/,
  );
  expect(() => configurePages(html, { MAIN_PUBLIC_MAINTENANCE: '" onload="' })).toThrow(
    /MAIN_PUBLIC_MAINTENANCE/,
  );
  expect(() => configurePages('<html>', {})).toThrow(/default Pages/);
  expect(() => configurePages(html + html, {})).toThrow(/default Pages/);
});

it('detects net tree changes and releases anywhere since the successful upload', () => {
  const readGit =
    (tree, version) =>
    (...args) => {
      if (args[0] === 'rev-parse') return args[1] === `${previous}:miniapp` ? 'old' : tree;
      expect(args[0]).toBe('show');
      return JSON.stringify({
        version: args[1] === `${previous}:package.json` ? '1.0.0' : version,
      });
    };
  expect(needsUpload(previous, sha, readGit('new', '1.0.0'))).toBe(true);
  expect(needsUpload(previous, sha, readGit('old', '1.2.0'))).toBe(true);
  expect(needsUpload(previous, sha, readGit('old', '1.0.0'))).toBe(false);
  expect(() => needsUpload(previous, sha, readGit('old', undefined))).toThrow(/Missing version/);
});

function uploadHarness(state, current = head) {
  const api = vi.fn((endpoint) => {
    if (endpoint.startsWith('deployments?')) return state ? [{ id: 3, sha: previous }] : [];
    if (endpoint === 'deployments/3/statuses?per_page=1') return [{ state }];
    if (endpoint === 'git/ref/heads/main') return current;
    if (endpoint === 'deployments') return { id: 5, sha };
    if (endpoint !== 'deployments/5/statuses') throw new Error(endpoint);
  });
  return { sha, api, send: vi.fn(), changed: vi.fn(() => false) };
}

it('only skips unchanged trees with a successful receipt; a skipped run creates no receipt', () => {
  const unchanged = uploadHarness('success');
  reconcileMiniapp(unchanged);
  expect(unchanged.changed).toHaveBeenCalledWith(previous, sha);
  expect(unchanged.send).not.toHaveBeenCalled();
  expect(unchanged.api).toHaveBeenCalledTimes(2);
  for (const state of [undefined, 'pending', 'failure']) {
    const retry = uploadHarness(state);
    reconcileMiniapp(retry);
    expect(retry.send).toHaveBeenCalledOnce();
    expect(retry.api).toHaveBeenLastCalledWith('deployments/5/statuses', { state: 'success' });
  }
});

it('does not advance the successful upload baseline on failure or when superseded', () => {
  const stale = uploadHarness(undefined, { object: { sha: previous } });
  reconcileMiniapp(stale);
  expect(stale.send).not.toHaveBeenCalled();
  const failed = uploadHarness('success');
  failed.changed.mockReturnValue(true);
  failed.send.mockImplementation(() => {
    throw new Error('upload failed');
  });
  expect(() => reconcileMiniapp(failed)).toThrow('upload failed');
  expect(failed.api).toHaveBeenLastCalledWith('deployments/5/statuses', { state: 'failure' });
});

it('packages the commit-pinned assets under candidate and waits for that exact version', async () => {
  expect(release.cdn).toBe(
    'https://cdn.npmmirror.com/packages/werewolf-judge-cdn/0.0.0-ga1234567/files',
  );
  const run = vi.fn((args, directory) => {
    expect(args).toEqual(['publish', '--access', 'public', '--tag', 'candidate']);
    const manifest = readFileSync(`${directory}/index.js`, 'utf8');
    expect(manifest).toContain('"assets/require-main-head/action.yml"');
    expect(JSON.parse(readFileSync(`${directory}/package.json`, 'utf8')).version).toBe(
      release.version,
    );
  });
  const wait = vi.fn();
  const options = {
    run,
    wait,
    source: '.github/actions',
    request: async () => new Response(null, { status: 404 }),
  };
  expect(await stageAssets(release, options)).toBe(false);
  expect(run).toHaveBeenCalledOnce();
  expect(wait).toHaveBeenCalledWith({ name: 'werewolf-judge-cdn', version: release.version });
});

it('reuses an existing version and never treats an outage as permission to publish', async () => {
  const run = vi.fn();
  const request = async () => Response.json({ version: release.version });
  expect(await stageAssets(release, { run, request })).toBe(true);
  await expect(
    stageAssets(release, { run, request: async () => new Response(null, { status: 503 }) }),
  ).rejects.toThrow('503');
  expect(run).not.toHaveBeenCalled();
});

it('requires both mirror metadata and the CDN artifact, even if the sync trigger fails', async () => {
  const sleep = vi.fn();
  let polls = 0;
  const request = async (url, options) => {
    if (options.method === 'PUT') return new Response(null, { status: 503 });
    if (url === `${release.cdn}/index.js`)
      return new Response(null, { status: polls === 2 ? 404 : 200 });
    return Response.json({ version: ++polls === 1 ? 'older' : release.version });
  };
  await syncMirror(release, { request, sleep });
  expect(sleep).toHaveBeenCalledTimes(2);
});

it('promotes by immutable version, never the racing candidate tag, only for current main', () => {
  const run = vi.fn();
  promoteAssets(release, { api: () => ({ object: { sha: previous } }), run });
  expect(() => promoteAssets(release, { api: () => ({ object: {} }), run })).toThrow(
    'Invalid main',
  );
  expect(run).not.toHaveBeenCalled();
  promoteAssets(release, { api: () => head, run });
  expect(run).toHaveBeenCalledWith(['dist-tag', 'add', release.spec, 'latest']);
});
