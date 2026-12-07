import assert from 'node:assert/strict';
import { test } from 'vitest';

import { AVAILABILITY_DEADLINE_MS, awaitNpmVersion, versionUrl } from './await-npm-version.mjs';

const NAME = 'werewolf-judge-cdn';
const VERSION = '0.0.0-gc182e1bb';

/** Virtual clock: `sleep` advances time, so the test never waits. */
function harness(responses) {
  let clock = 0;
  const sleeps = [];
  const urls = [];
  const logs = [];
  const queue = [...responses];
  return {
    sleeps,
    urls,
    logs,
    options: {
      name: NAME,
      version: VERSION,
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      log: (line) => logs.push(line),
      request: async (url) => {
        urls.push(url);
        const next = queue.length > 1 ? queue.shift() : queue[0];
        if (next instanceof Error) throw next;
        return typeof next === 'number'
          ? new Response(JSON.stringify(`version not found: ${VERSION}`), { status: next })
          : new Response(JSON.stringify({ version: next }), { status: 200 });
      },
    },
  };
}

test('polls the version document with backoff until npm serves it', async () => {
  const h = harness([404, 404, 404, 404, 404, VERSION]);
  assert.deepEqual(await awaitNpmVersion(h.options), { attempts: 6, seconds: 95 });
  assert.deepEqual(h.sleeps, [5_000, 10_000, 20_000, 30_000, 30_000]);
  assert.ok(h.urls.every((url) => url === versionUrl(NAME, VERSION)));
  assert.equal(versionUrl(NAME, VERSION), `https://registry.npmjs.org/${NAME}/${VERSION}`);
  assert.ok(!h.logs.some((line) => line.startsWith('::warning')), 'a pending 404 is not a warning');
});

test('keeps polling through registry errors and reports them as warnings', async () => {
  const h = harness([503, new TypeError('fetch failed'), VERSION]);
  assert.equal((await awaitNpmVersion(h.options)).attempts, 3);
  const warnings = h.logs.filter((line) => line.startsWith('::warning'));
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /poll 1 HTTP 503/);
  assert.match(warnings[1], /poll 2 request error \(TypeError: fetch failed\)/);
});

test('fails at the deadline with the last observation and the manual-review hint', async () => {
  const h = harness([404]);
  await assert.rejects(awaitNpmVersion(h.options), (error) => {
    assert.match(
      error.message,
      new RegExp(`${NAME}@${VERSION} is not available on npm after 2700s`),
    );
    assert.match(error.message, /last: HTTP 404/);
    assert.match(error.message, /manual review/);
    assert.match(error.message, /Rerun this job only after the version is visible/);
    return true;
  });
  assert.equal(
    h.sleeps.reduce((sum, ms) => sum + ms, 0),
    AVAILABILITY_DEADLINE_MS,
    'the last sleep is clipped to the deadline',
  );
});

test('rejects a 200 whose document names another version', async () => {
  const h = harness(['0.0.0-g55f92885']);
  await assert.rejects(awaitNpmVersion(h.options), /returned version "0.0.0-g55f92885"/);
});
