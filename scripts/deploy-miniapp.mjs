import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

import { github, stillCurrent } from './production-head.mjs';

const environment = 'wechat-development';
const task = 'upload-miniapp';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd();

function upload() {
  const key = '.miniapp-upload.pem';
  const { MINIAPP_UPLOAD_KEY, ...env } = process.env;
  delete env.GH_TOKEN;
  writeFileSync(key, MINIAPP_UPLOAD_KEY, { mode: 0o600, flag: 'wx' });
  try {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
    execFileSync(
      'npx',
      [
        '--yes',
        'miniprogram-ci',
        'upload',
        '--pp',
        'miniapp',
        '--pkp',
        key,
        '--appid',
        'wx7f0c3bea5873908c',
        '--uv',
        version,
        '--desc',
        `CI deploy: ${git('log', '-1', '--pretty=%s')}`,
        '-r',
        '1',
      ],
      { stdio: 'inherit', env },
    );
  } finally {
    rmSync(key);
  }
}

export function needsUpload(previous, sha, readGit = git) {
  // Full checkout: compare actual trees and include releases buried in a
  // multi-commit push or skipped while a newer main run overtook them.
  if (readGit('rev-parse', `${previous}:miniapp`) !== readGit('rev-parse', `${sha}:miniapp`))
    return true;
  const version = (commit) => {
    const { version } = JSON.parse(readGit('show', `${commit}:package.json`));
    if (typeof version !== 'string' || !version) throw new Error(`Missing version at ${commit}`);
    return version;
  };
  return version(previous) !== version(sha);
}

export function reconcileMiniapp({ sha, api = github, send = upload, changed = needsUpload }) {
  // A green job may have skipped the upload. Only trust an explicit success
  // receipt. A failed/interrupted attempt leaves uncertain remote state: retry.
  const [previous] = api(`deployments?environment=${environment}&task=${task}&per_page=1`);
  if (previous) {
    const [status] = api(`deployments/${previous.id}/statuses?per_page=1`);
    if (status?.state === 'success' && !changed(previous.sha, sha)) {
      process.stdout.write(`Miniapp unchanged since successful upload ${previous.sha}\n`);
      return;
    }
  }
  if (!stillCurrent(sha, api)) return;
  const deployment = api('deployments', {
    ref: sha,
    environment,
    task,
    auto_merge: false,
    required_contexts: [],
    production_environment: false,
  });
  if (!Number.isSafeInteger(deployment.id) || deployment.sha !== sha)
    throw new Error(`Expected a WeChat deployment for ${sha}`);
  const endpoint = `deployments/${deployment.id}/statuses`;
  try {
    send();
  } catch (error) {
    api(endpoint, { state: 'failure' });
    throw error;
  }
  api(endpoint, { state: 'success' });
}

if (import.meta.main) reconcileMiniapp({ sha: process.env.GITHUB_SHA });
