/** Verify the immutable CDN payload before publishing HTML that references it. */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const CONCURRENCY = 8;
const MAX_ATTEMPTS = 3;
const TRANSIENT_STATUS = new Set([502, 503, 504]);
const TRANSIENT_CODES = new Set([
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
  'ECONNRESET',
  'ETIMEDOUT',
]);

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const filename = path.join(directory, entry.name);
      return entry.isDirectory() ? listFiles(filename) : [filename];
    }),
  );
  return nested.flat();
}

/** Retry the entire GET, including interrupted body reads, with a fresh deadline. */
async function fetchAsset({ url, key, request, attemptTimeoutMs, log }) {
  for (let attempt = 1; ; attempt++) {
    const started = performance.now();
    let response;
    let reason;
    let cause;
    try {
      response = await request(url, { signal: AbortSignal.timeout(attemptTimeoutMs) });
      if (response.ok) return { body: Buffer.from(await response.arrayBuffer()), attempt };
    } catch (error) {
      cause = error;
      if (error.name === 'TimeoutError') reason = `TimeoutError, limit ${attemptTimeoutMs}ms`;
      else if (error instanceof TypeError && TRANSIENT_CODES.has(error.cause?.code))
        reason = error.cause.code;
      else throw new Error(`${key}: request failed (${error.message})`, { cause: error });
    }
    if (!cause) {
      await response.body?.cancel();
      reason = `HTTP ${response.status}`;
      if (!TRANSIENT_STATUS.has(response.status)) throw new Error(`${key}: ${reason}`);
    }
    const elapsedMs = Math.round(performance.now() - started);
    const failure = `${key}: attempt ${attempt}/${MAX_ATTEMPTS} failed (${reason}) after ${elapsedMs}ms`;
    if (attempt === MAX_ATTEMPTS) throw new Error(failure, { cause });
    const backoffMs = 250 * 2 ** (attempt - 1);
    const waitMs = backoffMs + Math.floor(Math.random() * backoffMs);
    log(`::warning title=CDN verification retry::${failure}; retrying in ${waitMs}ms`);
    await delay(waitMs);
  }
}

/**
 * Fail on missing, stale, or corrupt assets. Each request has its own deadline;
 * the wall-clock budget of the whole check is the workflow step's timeout-minutes.
 */
export async function verifyCdnArtifacts({
  directory,
  cdnBase,
  request = fetch,
  attemptTimeoutMs = 30_000,
  log = console.log,
}) {
  const files = await listFiles(path.join(directory, 'assets'));
  if (!files.some((filename) => filename.endsWith('.js')))
    throw new Error('Release contains no JavaScript assets');
  const assets = files.map((filename) => ({
    filename,
    key: path.relative(directory, filename).split(path.sep).join('/'),
  }));
  let nextIndex = 0;
  let retries = 0;
  const digest = (data) => createHash('sha256').update(data).digest('hex');
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, assets.length) }, async () => {
      while (nextIndex < assets.length) {
        const asset = assets[nextIndex++];
        const { body, attempt } = await fetchAsset({
          url: `${cdnBase}/${asset.key}`,
          key: asset.key,
          request,
          attemptTimeoutMs,
          log,
        });
        retries += attempt - 1;
        const expected = await readFile(asset.filename);
        if (digest(body) !== digest(expected))
          throw new Error(`${asset.key}: content digest mismatch`);
      }
    }),
  );
  return { count: assets.length, retries };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const cdnBase = process.argv[2];
  if (!cdnBase || !URL.canParse(cdnBase)) throw new Error('Expected an absolute CDN base URL');
  const started = performance.now();
  const { count, retries } = await verifyCdnArtifacts({ directory: 'dist', cdnBase });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(
    `Verified ${count} CDN artifacts against the local release payload in ${seconds}s (${retries} retries)`,
  );
}
