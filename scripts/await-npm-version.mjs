/**
 * Wait until the npm registry serves a freshly published version.
 *
 * `npm publish` returns once the registry accepts the upload (HTTP 202). npm
 * then scans the package before making it available; the version document
 * returns 404 until the scan finishes. npm documents the scan as typically
 * about five minutes and up to 15 minutes or more at peak times or depending
 * on package content and size, with no service guarantee:
 * https://github.blog/changelog/2026-07-28-npm-publish-time-malware-scanning-and-dual-use-metadata
 *
 * For `werewolf-judge-cdn` (a 30-70 MB asset package) the accepted-to-available
 * time measured from the registry's own publish timestamps spans 251-1523 s,
 * and the previous 5 s `npm view` poll saw each version within 21 s of that
 * timestamp, so the wait is the scan itself, not caching. The deadline covers
 * that range with margin; a version still missing after it may be held for
 * manual review or blocked, which needs a maintainer, not a longer wait.
 */
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export const AVAILABILITY_DEADLINE_MS = 45 * 60_000;
const REQUEST_TIMEOUT_MS = 15_000;
const FIRST_POLL_INTERVAL_MS = 5_000;
const MAX_POLL_INTERVAL_MS = 30_000;
const REGISTRY = 'https://registry.npmjs.org';

/**
 * What `fetch` throws when the registry cannot be reached or does not answer
 * in time: `TypeError: fetch failed` from undici before the response headers,
 * `TypeError: terminated` while reading the body, or the `TimeoutError` of
 * `AbortSignal.timeout`. Anything else is a programming error and propagates.
 */
function isTransportError(error) {
  return (
    error.name === 'TimeoutError' ||
    (error instanceof TypeError &&
      (error.message === 'fetch failed' || error.message === 'terminated'))
  );
}

/** Version document URL; a 404 is not cached by the registry edge. */
export function versionUrl(name, version) {
  return `${REGISTRY}/${encodeURIComponent(name)}/${encodeURIComponent(version)}`;
}

/**
 * Poll the version document until it returns 200 for `version`, backing off
 * from 5 s to 30 s between polls. A 404 means the scan is still pending. Any
 * other status or a transport error is logged and polled again, because the
 * registry is expected to answer within the deadline; the deadline error
 * carries the last observation for diagnosis.
 */
export async function awaitNpmVersion({
  name,
  version,
  deadlineMs = AVAILABILITY_DEADLINE_MS,
  request = fetch,
  sleep = delay,
  now = () => performance.now(),
  log = console.log,
}) {
  const url = versionUrl(name, version);
  const started = now();
  const elapsedSeconds = () => Math.round((now() - started) / 1000);
  let interval = FIRST_POLL_INTERVAL_MS;
  // Kept apart so a transport error on a short final poll cannot hide the
  // registry's last answer.
  let lastStatus = 'none';
  let lastError = 'none';
  const transportError = (attempt, error) => {
    // undici puts the socket or DNS reason in `cause`: a code such as ECONNRESET
    // or ENOTFOUND, or only a message such as "bad port".
    const cause = error.cause?.code ?? error.cause?.message;
    const reason = cause ? ` [${cause}]` : '';
    lastError = `${error.name}: ${error.message}${reason} (poll ${attempt})`;
    log(
      `::warning title=npm availability::${name}@${version}: poll ${attempt} request error (${error.name}: ${error.message}${reason})`,
    );
  };
  for (let attempt = 1; ; attempt++) {
    const remaining = deadlineMs - (now() - started);
    if (remaining <= 0)
      throw new Error(
        `${name}@${version} is not available on npm after ${elapsedSeconds()}s ` +
          `(${attempt - 1} polls of ${url}; last HTTP status: ${lastStatus}; last request error: ${lastError}). npm may be holding the version ` +
          `for manual review or have blocked it: check the publisher's email and ` +
          `https://www.npmjs.com/package/${name}; a blocked version never becomes available, ` +
          `so ship a new commit or appeal. Rerun this job only after the version is visible: ` +
          `the pre-publish check cannot see a version under scan, so an earlier rerun runs ` +
          `npm publish again.`,
      );
    let response;
    try {
      response = await request(url, {
        signal: AbortSignal.timeout(Math.min(REQUEST_TIMEOUT_MS, Math.ceil(remaining))),
        headers: { accept: 'application/json' },
      });
    } catch (error) {
      if (!isTransportError(error)) throw error;
      transportError(attempt, error);
    }
    if (response?.status === 200) {
      let body;
      try {
        body = await response.json();
      } catch (error) {
        if (!isTransportError(error))
          throw new Error(`${url}: poll ${attempt} returned HTTP 200 with an unreadable body`, {
            cause: error,
          });
        lastStatus = `200 with an interrupted body (poll ${attempt})`;
        transportError(attempt, error);
      }
      // `response.json()` never resolves to undefined, so this means the body was read.
      if (body !== undefined) {
        if (body?.version !== version)
          throw new Error(
            `${url}: poll ${attempt} returned HTTP 200 without version ${version}: ` +
              JSON.stringify(body).slice(0, 300),
          );
        return { attempts: attempt, seconds: elapsedSeconds() };
      }
    } else if (response) {
      lastStatus = `${response.status} (poll ${attempt})`;
      if (response.status !== 404)
        log(
          `::warning title=npm availability::${name}@${version}: poll ${attempt} HTTP ${response.status}`,
        );
      await response.body?.cancel();
    }
    log(
      `Waiting for npm to make ${name}@${version} available (${elapsedSeconds()}s, last HTTP status: ${lastStatus})`,
    );
    await sleep(Math.min(interval, Math.max(0, deadlineMs - (now() - started))));
    interval = Math.min(interval * 2, MAX_POLL_INTERVAL_MS);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [name, version] = process.argv.slice(2);
  if (!name || !version) throw new Error('Usage: await-npm-version.mjs <package> <version>');
  try {
    const { attempts, seconds } = await awaitNpmVersion({ name, version });
    console.log(`npm serves ${name}@${version} after ${seconds}s (${attempts} polls)`);
  } catch (error) {
    console.log(`::error title=npm availability::${error.message}`);
    process.exitCode = 1;
  }
}
