import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';

import { verifyCdnArtifacts } from './verify-cdn-artifacts.mjs';

test('checks actual JS; rejects stale and missing payloads', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'cdn-verification-'));
  try {
    await mkdir(path.join(directory, 'assets'));
    await writeFile(path.join(directory, 'assets/index.js'), 'release-js');
    const options = { directory, cdnBase: 'https://cdn.example/release' };
    const request = async () => new Response('release-js');
    assert.deepEqual(await verifyCdnArtifacts({ ...options, request }), { count: 1, retries: 0 });
    const server = createServer((_incoming, response) => response.end('release-js'));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      assert.deepEqual(
        await verifyCdnArtifacts({
          ...options,
          cdnBase: `http://127.0.0.1:${server.address().port}`,
        }),
        { count: 1, retries: 0 },
      );
    } finally {
      server.closeAllConnections();
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
    await assert.rejects(
      verifyCdnArtifacts({ ...options, request: async () => new Response('old') }),
      /digest mismatch/,
    );
    await assert.rejects(
      verifyCdnArtifacts({ ...options, request: async () => new Response('', { status: 404 }) }),
      /HTTP 404/,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

async function withRelease(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'cdn-verification-'));
  try {
    await mkdir(path.join(directory, 'assets'));
    await writeFile(path.join(directory, 'assets/index.js'), 'release-js');
    await run({ directory, cdnBase: 'https://cdn.example/release' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/**
 * Never answers; rejects only when the per-attempt deadline aborts it. Node unrefs
 * the AbortSignal.timeout timer, so the interval stands in for the open socket a
 * real stalled request holds; without it Node 22 exits with the test pending.
 */
const stall = (_url, { signal }) =>
  new Promise((_resolve, reject) => {
    const socket = setInterval(() => {}, 1_000);
    signal.addEventListener('abort', () => {
      clearInterval(socket);
      reject(signal.reason);
    });
  });

test('retries a timed-out request once with a fresh deadline and logs the retry', () =>
  withRelease(async (options) => {
    const lines = [];
    const signals = [];
    let calls = 0;
    const request = async (url, init) => {
      signals.push(init.signal);
      calls += 1;
      return calls === 1 ? stall(url, init) : new Response('release-js');
    };
    const result = await verifyCdnArtifacts({
      ...options,
      request,
      attemptTimeoutMs: 20,
      log: (line) => lines.push(line),
    });
    assert.deepEqual(result, { count: 1, retries: 1 });
    assert.equal(calls, 2);
    assert.notEqual(signals[0], signals[1]);
    assert.equal(lines.length, 1);
    assert.match(
      lines[0],
      /^::warning title=CDN verification retry::assets\/index\.js: attempt 1\/2 timed out \(TimeoutError, limit 20ms\) after \d+ms; retrying$/,
    );
  }));

test('fails with the asset name once the retry also times out', () =>
  withRelease(async (options) => {
    const lines = [];
    let calls = 0;
    const request = (url, init) => {
      calls += 1;
      return stall(url, init);
    };
    await assert.rejects(
      verifyCdnArtifacts({
        ...options,
        request,
        attemptTimeoutMs: 20,
        log: (line) => lines.push(line),
      }),
      (error) => {
        assert.match(
          error.message,
          /^assets\/index\.js: timed out on all 2 attempts \(last: TimeoutError, limit 20ms, after \d+ms\)$/,
        );
        assert.equal(error.cause.name, 'TimeoutError');
        return true;
      },
    );
    assert.equal(calls, 2);
    assert.equal(lines.length, 1);
  }));

test('does not retry HTTP errors, digest mismatches, or network errors', () =>
  withRelease(async (options) => {
    const cases = [
      [() => new Response('', { status: 503 }), /^Error: assets\/index\.js: HTTP 503$/],
      [() => new Response('old'), /^Error: assets\/index\.js: content digest mismatch$/],
      [
        () => {
          throw new TypeError('fetch failed', {
            cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }),
          });
        },
        /^Error: assets\/index\.js: request failed \(fetch failed\)$/,
      ],
    ];
    for (const [respond, expected] of cases) {
      const lines = [];
      let calls = 0;
      const request = async () => {
        calls += 1;
        return respond();
      };
      await assert.rejects(
        verifyCdnArtifacts({ ...options, request, log: (line) => lines.push(line) }),
        expected,
      );
      assert.equal(calls, 1);
      assert.deepEqual(lines, []);
    }
  }));

test('retries an undici connect timeout once, like its own deadline', () =>
  withRelease(async (options) => {
    const lines = [];
    let calls = 0;
    const request = async () => {
      calls += 1;
      if (calls === 1)
        throw new TypeError('fetch failed', {
          cause: Object.assign(new Error('Connect Timeout Error'), {
            code: 'UND_ERR_CONNECT_TIMEOUT',
          }),
        });
      return new Response('release-js');
    };
    const result = await verifyCdnArtifacts({
      ...options,
      request,
      log: (line) => lines.push(line),
    });
    assert.deepEqual(result, { count: 1, retries: 1 });
    assert.equal(lines.length, 1);
    assert.match(
      lines[0],
      /attempt 1\/2 timed out \(UND_ERR_CONNECT_TIMEOUT, undici connect timeout\) after \d+ms; retrying$/,
    );
  }));

test('keeps the network cause on a non-timeout failure', () =>
  withRelease(async (options) => {
    const cause = Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
    await assert.rejects(
      verifyCdnArtifacts({
        ...options,
        request: async () => {
          throw new TypeError('fetch failed', { cause });
        },
      }),
      (error) => {
        assert.equal(error.cause.cause, cause);
        return true;
      },
    );
  }));

test('retries a body that stalls after the headers with real fetch', () =>
  withRelease(async ({ directory }) => {
    let hits = 0;
    const server = createServer((_incoming, response) => {
      hits += 1;
      response.writeHead(200, { 'content-length': String('release-js'.length) });
      response.write('rel');
      if (hits === 2) response.end('ease-js');
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const lines = [];
    try {
      const result = await verifyCdnArtifacts({
        directory,
        cdnBase: `http://127.0.0.1:${server.address().port}`,
        attemptTimeoutMs: 200,
        log: (line) => lines.push(line),
      });
      assert.deepEqual(result, { count: 1, retries: 1 });
      assert.equal(hits, 2);
      assert.match(
        lines[0],
        /attempt 1\/2 timed out \(TimeoutError, limit 200ms\) after \d+ms; retrying$/,
      );
    } finally {
      server.closeAllConnections();
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  }));
