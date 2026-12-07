import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'vitest';
import { parse } from 'yaml';

import { AVAILABILITY_DEADLINE_MS, awaitNpmVersion, versionUrl } from './await-npm-version.mjs';

const NAME = 'werewolf-judge-cdn';
const VERSION = '0.0.0-gc182e1bb';

/** Virtual clock: `sleep` advances time, so the test never waits. */
function harness(responses) {
  let clock = 0;
  const sleeps = [];
  const requests = [];
  const cancelled = [];
  const logs = [];
  const queue = [...responses];
  const pendingBody = () =>
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('"version not found"'));
      },
      cancel() {
        cancelled.push(requests.length);
      },
    });
  return {
    sleeps,
    requests,
    cancelled,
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
      request: async (url, init) => {
        requests.push({ url, init });
        const next = queue.length > 1 ? queue.shift() : queue[0];
        if (next instanceof Error) throw next;
        if (next instanceof Response) return next;
        return typeof next === 'number'
          ? new Response(pendingBody(), { status: next })
          : new Response(JSON.stringify({ version: next }), { status: 200 });
      },
    },
  };
}

test('polls the version document with backoff until npm serves it', async () => {
  const h = harness([404, 404, 404, 404, 404, VERSION]);
  assert.deepEqual(await awaitNpmVersion(h.options), { attempts: 6, seconds: 95 });
  assert.deepEqual(h.sleeps, [5_000, 10_000, 20_000, 30_000, 30_000]);
  assert.equal(versionUrl(NAME, VERSION), `https://registry.npmjs.org/${NAME}/${VERSION}`);
  assert.ok(h.requests.every(({ url }) => url === versionUrl(NAME, VERSION)));
  assert.ok(h.requests.every(({ init }) => init.signal instanceof AbortSignal));
  assert.deepEqual(h.cancelled, [1, 2, 3, 4, 5], 'every pending response body is released');
  assert.ok(!h.logs.some((line) => line.startsWith('::warning')), 'a pending 404 is not a warning');
});

test('keeps polling through registry errors and transport errors, as warnings', async () => {
  const h = harness([
    503,
    new TypeError('fetch failed'),
    new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
    VERSION,
  ]);
  assert.equal((await awaitNpmVersion(h.options)).attempts, 4);
  const warnings = h.logs.filter((line) => line.startsWith('::warning'));
  assert.equal(warnings.length, 3);
  assert.match(warnings[0], /poll 1 HTTP 503/);
  assert.match(warnings[1], /poll 2 request error \(TypeError: fetch failed\)/);
  assert.match(
    warnings[2],
    /poll 3 request error \(TimeoutError: The operation was aborted due to timeout\)/,
  );
});

test('lets a programming error escape instead of polling past it', async () => {
  const h = harness([new RangeError('bad argument')]);
  await assert.rejects(awaitNpmVersion(h.options), RangeError);
  assert.equal(h.requests.length, 1);
});

test('fails at the deadline with the last observation and the manual-review hint', async () => {
  const h = harness([404]);
  await assert.rejects(awaitNpmVersion(h.options), (error) => {
    assert.match(
      error.message,
      /^werewolf-judge-cdn@0\.0\.0-gc182e1bb is not available on npm after 2700s/,
    );
    assert.match(error.message, /last HTTP status: 404 \(poll \d+\); last request error: none\)/);
    assert.match(error.message, /manual review/);
    assert.match(error.message, /never becomes available/);
    assert.match(error.message, /Rerun this job only after the version is visible/);
    return true;
  });
  assert.equal(
    h.sleeps.reduce((sum, ms) => sum + ms, 0),
    AVAILABILITY_DEADLINE_MS,
    'the last sleep is clipped to the deadline',
  );
});

test('sends the final poll when less than one request timeout is left', async () => {
  // performance.now() is fractional, so the remaining budget usually is too.
  const h = harness([404]);
  await assert.rejects(
    awaitNpmVersion({ ...h.options, deadlineMs: 7_000.5 }),
    /last HTTP status: 404 \(poll 2\)/,
  );
  assert.equal(h.requests.length, 2);
});

test('keeps the last HTTP status when the final poll times out', async () => {
  const h = harness([
    404,
    404,
    new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
  ]);
  await assert.rejects(
    awaitNpmVersion({ ...h.options, deadlineMs: 15_000.5 }),
    /last HTTP status: 404 \(poll 2\); last request error: TimeoutError: The operation was aborted due to timeout \(poll 3\)/,
  );
});

test('polls again when the connection drops while reading a 200 body', async () => {
  const dropped = new Response(
    new ReadableStream({
      start(controller) {
        controller.error(new TypeError('terminated'));
      },
    }),
    { status: 200 },
  );
  const h = harness([dropped, VERSION]);
  assert.equal((await awaitNpmVersion(h.options)).attempts, 2);
  assert.ok(
    h.logs.some((line) => line.includes('last HTTP status: 200 with an interrupted body (poll 1)')),
  );
  assert.match(
    h.logs.find((line) => line.startsWith('::warning')),
    /poll 1 request error \(TypeError: terminated\)/,
  );
});

test('names the transport error cause code', async () => {
  const h = harness([new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }), VERSION]);
  await awaitNpmVersion(h.options);
  assert.match(h.logs[0], /poll 1 request error \(TypeError: fetch failed \[ECONNRESET\]\)/);
});

test('names the transport error cause when it has no code', async () => {
  const h = harness([new TypeError('fetch failed', { cause: new Error('bad port') }), VERSION]);
  await awaitNpmVersion(h.options);
  assert.match(h.logs[0], /poll 1 request error \(TypeError: fetch failed \[bad port\]\)/);
});

test('rejects a 200 that names another version or cannot be read', async () => {
  await assert.rejects(
    awaitNpmVersion(harness(['0.0.0-g55f92885']).options),
    /poll 1 returned HTTP 200 without version 0\.0\.0-gc182e1bb: \{"version":"0\.0\.0-g55f92885"\}/,
  );
  for (const falsy of ['null', 'false', '0', '""']) {
    const h = harness([new Response(falsy, { status: 200 })]);
    await assert.rejects(awaitNpmVersion(h.options), (error) => {
      assert.ok(
        error.message.startsWith(
          `${versionUrl(NAME, VERSION)}: poll 1 returned HTTP 200 without version`,
        ),
      );
      return true;
    });
    assert.equal(h.requests.length, 1, `${falsy} body fails on the first poll`);
  }
  await assert.rejects(
    awaitNpmVersion(harness([new Response('<html>', { status: 200 })]).options),
    (error) => {
      assert.ok(error.message.startsWith(`${versionUrl(NAME, VERSION)}: poll 1 returned HTTP 200`));
      assert.ok(error.cause instanceof SyntaxError);
      return true;
    },
  );
});

test('the publish step outlives the availability deadline', async () => {
  const workflow = parse(await readFile('.github/workflows/ci.yml', 'utf8'));
  const step = workflow.jobs['publish-frontend-assets'].steps.find(
    ({ run }) => typeof run === 'string' && run.includes('scripts/await-npm-version.mjs'),
  );
  assert.ok(step, 'publish-frontend-assets runs await-npm-version.mjs');
  // Leave room for packing and uploading the tarball before the wait starts.
  assert.ok(step['timeout-minutes'] * 60_000 >= AVAILABILITY_DEADLINE_MS + 5 * 60_000);
});
