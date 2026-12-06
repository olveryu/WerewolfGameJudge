/** Verify the immutable CDN payload before publishing HTML that references it. */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

const CONCURRENCY = 8;
/** A timed-out GET is retried once; every other failure is final. */
const MAX_ATTEMPTS = 2;
/**
 * Timeouts below our own deadline surface as `TypeError: fetch failed` with this
 * undici cause code: no connection within undici's 10s connectTimeout.
 */
const CONNECT_TIMEOUT_CODE = 'UND_ERR_CONNECT_TIMEOUT';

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

/**
 * Names which deadline fired: our per-attempt `TimeoutError` (with its limit), or
 * undici's own connect timeout, which fires before ours and has its own limit.
 */
function timeoutReason(error, attemptTimeoutMs) {
  if (error.name === 'TimeoutError') return `TimeoutError, limit ${attemptTimeoutMs}ms`;
  if (error instanceof TypeError && error.cause?.code === CONNECT_TIMEOUT_CODE)
    return `${CONNECT_TIMEOUT_CODE}, undici connect timeout`;
  return null;
}

/**
 * GET one asset with a fresh deadline per attempt. AbortSignal.timeout also covers
 * the body read and rejects with a `TimeoutError` DOMException. Only timeouts are
 * retried: a GET is idempotent and a stalled transfer can recover. An HTTP error
 * (missing or unsynced release) and any other network error fail at once. The
 * timed-out attempt already waited out its limit, so the retry needs no backoff.
 */
async function fetchAsset({ url, key, request, attemptTimeoutMs, log }) {
  for (let attempt = 1; ; attempt++) {
    const started = performance.now();
    let response;
    let body;
    try {
      response = await request(url, { signal: AbortSignal.timeout(attemptTimeoutMs) });
      if (response.ok) body = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      const reason = timeoutReason(error, attemptTimeoutMs);
      if (reason === null)
        throw new Error(`${key}: request failed (${error.message})`, { cause: error });
      const elapsedMs = Math.round(performance.now() - started);
      if (attempt === MAX_ATTEMPTS)
        throw new Error(
          `${key}: timed out on all ${MAX_ATTEMPTS} attempts (last: ${reason}, after ${elapsedMs}ms)`,
          { cause: error },
        );
      log(
        `::warning title=CDN verification retry::${key}: attempt ${attempt}/${MAX_ATTEMPTS} timed out (${reason}) after ${elapsedMs}ms; retrying`,
      );
      continue;
    }
    if (!response.ok) throw new Error(`${key}: HTTP ${response.status}`);
    return { body, attempt };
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
    `Verified ${count} CDN artifacts against the local release payload in ${seconds}s (${retries} timed-out requests retried)`,
  );
}
