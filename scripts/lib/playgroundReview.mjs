import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { report } from '../visual-report.mjs';
import { artifactFor } from './visualArtifacts.mjs';
import { repository, visualWorkflow } from './visualPlan.mjs';

const execute = promisify(execFile);
const workflows = new Map([
  ['.github/workflows/ci-pr.yml', 'pull_request'],
  ['.github/workflows/ci.yml', 'push'],
  [visualWorkflow, 'workflow_dispatch'],
]);
const limit = 16 * 1024 * 1024;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

class ReviewError extends Error {}

async function github(path, maxBuffer = limit, headers = []) {
  try {
    const { stdout } = await execute('gh', ['api', `repos/${repository}/${path}`, ...headers], {
      encoding: 'buffer',
      maxBuffer,
      timeout: 120000,
    });
    return stdout;
  } catch (cause) {
    throw new ReviewError('GitHub 读取失败，请检查运行编号、网络和本机 gh 登录权限。', { cause });
  }
}

const actions = async (path) => JSON.parse(await github(`actions/${path}`));

async function archive(directory, item) {
  const bytes = await github(`actions/artifacts/${item.id}/zip`, 256 * 1024 * 1024);
  assert.equal(`sha256:${sha256(bytes)}`, item.digest);
  const path = join(directory, `${item.id}.zip`);
  await writeFile(path, bytes, { mode: 0o600 });
  const { stdout } = await execute('unzip', ['-Z1', path], { timeout: 10000 });
  const names = stdout.trimEnd().split('\n');
  // Never extract paths or interpret archive members as markup or scripts.
  return async (name) => {
    assert.match(name, /^[\w-]+\.(png|json)$/);
    const matches = names.filter((entry) => entry.split('/').at(-1) === name);
    assert.equal(matches.length, 1);
    assert.match(matches[0], /^(?:[\w-]+\/)?[\w-]+\.(png|json)$/);
    const result = await execute('unzip', ['-p', path, matches[0]], {
      encoding: 'buffer',
      maxBuffer: limit,
      timeout: 10000,
    });
    return result.stdout;
  };
}

/** Reconcile the published index with its own checkout, not the current working tree. */
export function verifyReview(run, index, proof, candidates) {
  const { data, comparison } = proof;
  assert.equal(index.source.run, run.id);
  assert.equal(index.source.head, run.head_sha);
  assert.equal(index.source.checkout, data.plan.checkout);
  assert.equal(index.source.base, index.source.checkout);
  if (run.event !== 'pull_request') assert.equal(index.source.checkout, run.head_sha);
  assert.equal(index.attempt, run.run_attempt);
  assert.equal(index.comparison, 'complete');
  assert.equal(index.missing.length, 0);
  assert.equal(index.candidates.status, 'available');
  assert(Date.parse(index.candidates.expiresAt) > Date.now());
  const baselines = new Map(index.coverage.excluded.map((name) => [name, null]));
  for (const row of index.rows) {
    if (row.baselineBlob) baselines.set(row.name, row.baselineBlob);
  }
  const rebuilt = report(
    data,
    comparison,
    run.run_attempt,
    index.observedAt,
    {
      digest: candidates.digest.slice(7),
      expiresAt: index.candidates.expiresAt,
    },
    baselines,
  );
  assert.deepEqual(index, JSON.parse(rebuilt.json));
}

function artifact(run, artifacts, name) {
  try {
    return artifactFor(artifacts, name, run);
  } catch (cause) {
    throw new ReviewError(`${name} 缺失、已过期或与本次运行不符。`, { cause });
  }
}

async function openReport(id, readArchive) {
  const run = await actions(`runs/${id}`);
  if (
    run.id !== id ||
    run.repository.full_name !== repository ||
    run.head_repository?.full_name !== repository ||
    workflows.get(run.path) !== run.event ||
    run.status !== 'completed' ||
    !['success', 'failure'].includes(run.conclusion)
  )
    throw new ReviewError('请选择本仓库已完成的 PR、主分支或手动视觉运行。');
  const { artifacts, total_count: count } = await actions(`runs/${id}/artifacts?per_page=100`);
  assert.equal(count, artifacts.length);
  const bundle = artifact(run, artifacts, `visual-review-index-${run.run_attempt}`);
  const read = await readArchive(bundle);
  const index = JSON.parse(await read('visual-index.json'));
  if (index.comparison !== 'complete') throw new ReviewError('比较未完成，不能作为正式报告查看。');
  const candidates = artifact(
    run,
    artifacts,
    index.coverage.scope === 'full' ? 'visual-baselines' : 'visual-preview-candidates',
  );
  verifyReview(run, index, JSON.parse(await read('proof.json')), candidates);
  return { run, artifacts, bundle, candidates, index };
}

/** Return only verified PNG bytes for the indexed row. */
export async function reviewImages({ run, artifacts, index, candidates }, name, readArchive) {
  const row = index.rows.find((entry) => entry.name === name);
  assert(row);
  let baseline, candidate, diff;
  if (row.outcome === 'difference') {
    const read = await readArchive(artifact(run, artifacts, 'visual-diff-review'));
    [baseline, candidate, diff] = await Promise.all(
      ['expected', 'actual', 'diff'].map((kind) => read(name.replace(/\.png$/, `-${kind}.png`))),
    );
  } else {
    const read = await readArchive(candidates);
    candidate = await read(name);
    if (row.baselineBlob) {
      baseline = await github(`git/blobs/${row.baselineBlob}`, limit, [
        '-H',
        'Accept: application/vnd.github.raw+json',
      ]);
    }
  }
  assert.equal(sha256(candidate), row.candidateDigest);
  if (baseline) {
    const blob = createHash('sha1')
      .update(`blob ${baseline.length}\0`)
      .update(baseline)
      .digest('hex');
    assert.equal(blob, row.baselineBlob);
  }
  const images = {};
  for (const [kind, bytes] of Object.entries({ baseline, candidate, diff })) {
    if (!bytes) continue;
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    images[kind] = bytes.toString('base64');
  }
  return images;
}

/** Local Playground only. The client selects a run, never a repository, API URL or command. */
export function reviewMiddleware(port) {
  const directory = mkdtempSync(join(tmpdir(), 'playground-review-'));
  process.once('exit', () => rmSync(directory, { recursive: true, force: true }));
  const archives = new Map();
  const readArchive = (item) => {
    if (!archives.has(item.digest)) {
      archives.set(
        item.digest,
        archive(directory, item).catch((error) => {
          archives.delete(item.digest);
          throw error;
        }),
      );
    }
    return archives.get(item.digest);
  };
  const reports = new Map();
  async function load(path) {
    if (path === 'runs') {
      const { workflow_runs: runs } = await actions('runs?status=completed&per_page=50');
      return runs
        .filter(
          (run) =>
            workflows.get(run.path) === run.event &&
            run.head_repository?.full_name === repository &&
            ['success', 'failure'].includes(run.conclusion),
        )
        .slice(0, 12)
        .map((run) => ({
          id: run.id,
          attempt: run.run_attempt,
          title: run.display_title,
          head: run.head_sha,
          event: run.event,
        }));
    }
    const match = /^([1-9]\d{0,15})(?:\/([1-9]\d{0,15})\/([\w-]+\.png))?$/.exec(path);
    if (!match || !Number.isSafeInteger(Number(match[1]))) throw new ReviewError('运行编号无效。');
    const [, id, version, name] = match;
    if (!version) {
      const result = await openReport(Number(id), readArchive);
      reports.set(String(result.bundle.id), result);
      return {
        index: result.index,
        version: result.bundle.id,
        event: result.run.event,
        conclusion: result.run.conclusion,
        artifact: result.candidates.name,
      };
    }
    const result = reports.get(version);
    if (
      !result ||
      String(result.run.id) !== id ||
      [result.bundle, result.candidates].some((item) => Date.parse(item.expires_at) <= Date.now())
    )
      throw new ReviewError('报告失效，请重新加载。');
    return reviewImages(result, name, readArchive);
  }
  return (request, response, next) => {
    const prefix = '/preview/ci/';
    if (!request.url?.startsWith(prefix)) return next();
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const host = request.headers.host;
    if (
      request.method !== 'GET' ||
      ![`127.0.0.1:${port}`, `localhost:${port}`].includes(host) ||
      request.headers['sec-fetch-site'] !== 'same-origin' ||
      (request.headers.origin && request.headers.origin !== `http://${host}`)
    )
      return response.writeHead(403).end();
    void load(request.url.slice(prefix.length))
      .then((value) => response.end(JSON.stringify(value)))
      .catch((error) => {
        const message =
          error instanceof ReviewError
            ? error.message
            : '报告或 PNG 校验失败，请核对运行版本和产物完整性。';
        process.stderr.write(
          `[playground-review] ${message} ${error.code ?? error.cause?.code ?? ''}\n`,
        );
        response.writeHead(422).end(JSON.stringify({ message }));
      });
  };
}
