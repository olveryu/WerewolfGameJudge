import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { onTestFinished, test, vi } from 'vitest';

import {
  DIGEST_MARKER,
  LEDGER_MARKER,
  LEDGER_TITLE,
  e2eLedgerAdditions,
  extractCallLog,
  extractSnapshot,
  findDigestComment,
  findLedgerIssue,
  parseBundle,
  parseCliArgs,
  parseLedgerState,
  parseUnitResults,
  readBundleDir,
  readEvidence,
  readUnitResultsDir,
  renderDigest,
  renderLedgerBody,
  shouldPostNewComment,
  unitLedgerAdditions,
  updateLedger,
} from './e2e-failure-digest.mjs';

// Mirrors the real Playwright 1.60 error-context layout (four sections:
// Test info / Error details / Page snapshot / Test source). The call log is
// part of the error message text inside Error details — the document has no
// standalone step list.
const ERROR_MESSAGE = `Error: expect(locator).toBeVisible() failed

Locator: getByTestId('room-screen')
Expected: visible
Received: <element(s) not found>
Call log:
  - Expect "toBeVisible" with timeout 5000ms
  - waiting for getByTestId('room-screen')`;

const ERROR_CONTEXT = `# Test info

- Name: avalon.spec.ts >> Avalon >> host starts the game
- Location: e2e/specs/avalon.spec.ts:42:1

# Error details

\`\`\`
${ERROR_MESSAGE}
\`\`\`

# Page snapshot

\`\`\`yaml
- generic [ref=e1]:
  - heading "分配角色？" [ref=e2]
  - button "取消" [ref=e3]
\`\`\`

# Test source

\`\`\`ts
await expect(page.getByTestId('room-screen')).toBeVisible();
\`\`\`
`;

function failureRecord(overrides = {}) {
  return {
    specFile: 'e2e/specs/avalon.spec.ts',
    title: 'host starts the game',
    fullTitle: 'chromium › e2e/specs/avalon.spec.ts › Avalon › host starts the game',
    projectName: 'chromium',
    status: 'failed',
    retry: 2,
    durationMs: 30_123,
    errorMessage: ERROR_MESSAGE,
    errorStack: `${ERROR_MESSAGE}\n    at avalon.spec.ts:42:1`,
    attempts: [
      { retry: 0, status: 'failed', errorMessage: 'Error: first blow-up' },
      { retry: 2, status: 'failed', errorMessage: ERROR_MESSAGE },
    ],
    attachments: [
      { name: 'error-context', contentType: 'text/markdown' },
      { name: 'trace', contentType: 'application/zip' },
    ],
    errorContextFile: 'contexts/avalon-error-context.md',
    ...overrides,
  };
}

/** Lay out one artifact as a merged download extracts it: `<dir>/attempt-<n>/<file>`. */
function writeAttempt(dir, attempt, files) {
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(dir, `attempt-${attempt}`, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, typeof content === 'string' ? content : JSON.stringify(content));
  }
}

function bundleJson(shardIndex, failures, runStatus = failures.length > 0 ? 'failed' : 'passed') {
  return { runId: '9', shardIndex, generatedAt: 'x', runStatus, failures };
}

test('parseBundle returns the whole bundle and throws on anything that is not a bundle', () => {
  const record = failureRecord();
  const bundle = parseBundle(JSON.stringify(bundleJson('3', [record])), 'failure-bundle-3.json');
  assert.equal(bundle.shardIndex, '3');
  assert.deepEqual(bundle.failures, [record]);
  assert.throws(
    () => parseBundle('not json', 'failure-bundle-1.json'),
    /failure-bundle-1\.json is not valid JSON/,
  );
  assert.throws(
    () => parseBundle('{"nope": true}', 'failure-bundle-2.json'),
    /failure-bundle-2\.json has no failures array/,
  );
  assert.throws(
    () => parseBundle('{"failures": "x"}', 'failure-bundle-2.json'),
    /has no failures array/,
  );
});

test('parseBundle throws on a record missing a field the digest reads', () => {
  const { errorMessage: _dropped, ...withoutMessage } = failureRecord();
  assert.throws(
    () => parseBundle(JSON.stringify(bundleJson('3', [withoutMessage])), 'b.json'),
    /b\.json failures\[0\]\.errorMessage is not a string/,
  );
  assert.throws(
    () =>
      parseBundle(
        JSON.stringify(bundleJson('3', [failureRecord({ attempts: undefined })])),
        'b.json',
      ),
    /lacks the attempts or attachments array/,
  );
  assert.throws(
    () =>
      parseBundle(JSON.stringify(bundleJson('3', [failureRecord({ errorStack: 1 })])), 'b.json'),
    /errorStack is not a string/,
  );
  assert.throws(
    () => parseBundle(JSON.stringify(bundleJson('3', [null])), 'b.json'),
    /is not an object/,
  );
});

test('readBundleDir reads each shard from its highest attempt, whatever the listing order', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'digest-bundles-'));
  // Shard 1: failed on attempt 1, green on the re-run. Directory names sort attempt 10 before 2.
  writeAttempt(dir, 1, {
    'failure-bundle-1.json': bundleJson('1', [failureRecord({ errorContextFile: undefined })]),
  });
  writeAttempt(dir, 10, {
    'failure-bundle-1.json': bundleJson('1', []),
  });
  writeAttempt(dir, 2, {
    'failure-bundle-1.json': bundleJson('1', [failureRecord({ errorContextFile: undefined })]),
  });
  // Shard 2: failed on attempt 1 and was not re-run; its error context ships alongside.
  writeAttempt(dir, 1, {
    'failure-bundle-2.json': bundleJson('2', [failureRecord()]),
    'contexts/avalon-error-context.md': ERROR_CONTEXT,
  });
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  onTestFinished(() => log.mockRestore());
  const { entries, runFailures, bundleCount } = await readBundleDir(dir);
  assert.equal(bundleCount, 2);
  // Only bundles are selected and logged; contexts follow their bundle's attempt.
  assert.deepEqual(
    log.mock.calls.map(([line]) => line),
    [
      '[latest-attempt] failure-bundle-1.json: attempt 10',
      '[latest-attempt] failure-bundle-2.json: attempt 1',
    ],
  );
  assert.deepEqual(
    entries.map(({ shardIndex, attempt }) => ({ shardIndex, attempt })),
    [{ shardIndex: '2', attempt: 1 }],
  );
  assert.equal(entries[0].errorContextText, ERROR_CONTEXT);
  assert.deepEqual(runFailures, []);
  assert.deepEqual(await readBundleDir(path.join(dir, 'absent')), {
    entries: [],
    runFailures: [],
    bundleCount: 0,
  });
});

test('readBundleDir reports a shard whose newest run failed outside any test', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'digest-bundles-'));
  // Shard 3: a test failed on attempt 1; the re-run died in webServer before any test.
  writeAttempt(dir, 1, {
    'failure-bundle-3.json': bundleJson('3', [failureRecord({ errorContextFile: undefined })]),
  });
  writeAttempt(dir, 2, { 'failure-bundle-3.json': bundleJson('3', [], 'failed') });
  // Shard 4: only a flaky test, yet the run failed (a worker crash after it).
  writeAttempt(dir, 1, {
    'failure-bundle-4.json': bundleJson(
      '4',
      [failureRecord({ status: 'flaky', errorContextFile: undefined })],
      'timedout',
    ),
  });
  const { entries, runFailures } = await readBundleDir(dir);
  assert.deepEqual(
    entries.map(({ shardIndex }) => shardIndex),
    ['4'],
  );
  assert.deepEqual(runFailures, [
    { shardIndex: '3', runStatus: 'failed', attempt: 2 },
    { shardIndex: '4', runStatus: 'timedout', attempt: 1 },
  ]);
  const body = renderDigest({
    entries,
    runFailures,
    e2eResult: 'failure',
    runUrl: 'https://run/1',
    runAttempt: 2,
  });
  assert.match(body, /🛑 2 个分片在测试之外失败/);
  assert.match(body, /分片 3：Playwright 运行状态 failed，没有失败的测试/);
  assert.ok(body.includes('看该分片 job 日志 · 第 1 次运行的结果，之后的运行没有产出新结果'));
  // Shard 3's result comes from the current attempt, so its line carries no earlier-attempt note.
  const shard3Line = body.split('\n').find((line) => line.startsWith('- 分片 3：'));
  assert.ok(shard3Line?.endsWith('看该分片 job 日志'), shard3Line);
  assert.equal(shouldPostNewComment({ entries: [], runFailures, e2eResult: 'success' }), true);
});

test('readBundleDir throws on a downloaded entry that is not an attempt directory', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'digest-bundles-'));
  writeFileSync(path.join(dir, 'failure-bundle-1.json'), JSON.stringify(bundleJson('1', [])));
  await assert.rejects(
    readBundleDir(dir),
    /failure-bundle-1\.json is not an attempt-<n> directory/,
  );
});

test('parseBundle throws on a bundle without a run status or shard', () => {
  const { runStatus: _status, ...noStatus } = bundleJson('1', []);
  assert.throws(
    () => parseBundle(JSON.stringify(noStatus), 'b.json'),
    /b\.json has runStatus undefined/,
  );
  const { shardIndex: _shard, ...noShard } = bundleJson('1', []);
  assert.throws(() => parseBundle(JSON.stringify(noShard), 'b.json'), /b\.json has no shardIndex/);
});

test('readBundleDir reads the error context from the attempt of the selected bundle', async () => {
  const record = failureRecord({ errorContextFile: 'contexts/avalon-error-context.md' });
  // The same test failed on both attempts: same context file name, different snapshots.
  const both = mkdtempSync(path.join(tmpdir(), 'digest-bundles-'));
  writeAttempt(both, 1, {
    'failure-bundle-1.json': bundleJson('1', [record]),
    'contexts/avalon-error-context.md': 'attempt 1 snapshot',
  });
  writeAttempt(both, 2, {
    'failure-bundle-1.json': bundleJson('1', [record]),
    'contexts/avalon-error-context.md': 'attempt 2 snapshot',
  });
  // A newer attempt holding a context file without its bundle does not lend
  // that context to the older bundle.
  const orphan = mkdtempSync(path.join(tmpdir(), 'digest-bundles-'));
  writeAttempt(orphan, 1, {
    'failure-bundle-1.json': bundleJson('1', [record]),
    'contexts/avalon-error-context.md': 'attempt 1 snapshot',
  });
  writeAttempt(orphan, 2, { 'contexts/avalon-error-context.md': 'attempt 2 snapshot' });
  const pick = async (dir) =>
    (await readBundleDir(dir)).entries.map(({ attempt, errorContextText }) => ({
      attempt,
      errorContextText,
    }));
  assert.deepEqual(await pick(both), [{ attempt: 2, errorContextText: 'attempt 2 snapshot' }]);
  assert.deepEqual(await pick(orphan), [{ attempt: 1, errorContextText: 'attempt 1 snapshot' }]);
});

test('readBundleDir throws when a record names an error-context file that is not there', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'digest-bundles-'));
  writeAttempt(dir, 1, {
    'failure-bundle-1.json': bundleJson('1', [
      failureRecord({ errorContextFile: 'contexts/gone-error-context.md' }),
    ]),
  });
  await assert.rejects(readBundleDir(dir), /gone-error-context\.md/);
});

test('readUnitResultsDir reads each shard from its highest attempt and tags the attempt', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'digest-units-'));
  const failing = {
    testResults: [
      {
        name: '/repo/contracts/a.test.ts',
        status: 'failed',
        message: '',
        assertionResults: [
          { status: 'failed', fullName: 'a fails', failureMessages: ['Error: x'] },
        ],
      },
    ],
  };
  const green = { testResults: [] };
  writeAttempt(dir, 1, { 'test-results-root-1.json': failing });
  writeAttempt(dir, 2, { 'test-results-root-1.json': green });
  writeAttempt(dir, 1, { 'test-results-api-1.json': failing });
  const units = await readUnitResultsDir(dir);
  assert.deepEqual(
    units.map(({ source, attempt }) => ({ source, attempt })),
    [{ source: 'api-worker vitest', attempt: 1 }],
  );
  writeAttempt(dir, 1, { 'other.json': green });
  await assert.rejects(readUnitResultsDir(dir), /unknown unit-result file .*other\.json/);
});

test("readUnitResultsDir reports a suite that wrote no results on its job's newest attempt", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'digest-units-'));
  const green = { testResults: [] };
  // Only test-root shard 2 reran. The engine crashed; independent web results remain valid.
  writeAttempt(dir, 1, {
    'test-results-root-2.json': green,
    'test-results-engine-2.json': green,
    'test-results-web-2.json': green,
  });
  writeAttempt(dir, 2, {
    'test-results-root-2.json': green,
  });
  writeAttempt(dir, 1, { 'test-results-web-1.json': green, 'test-results-api-2.json': green });
  const units = await readUnitResultsDir(dir);
  assert.deepEqual(units, [
    {
      source: 'game-engine vitest',
      specFile: 'test-results-engine-2.json',
      fullTitle: '(no results on attempt 2)',
      errorMessage:
        "test-root 2 ran again on attempt 2 without uploading this suite's results; see that job's log",
      attempt: 2,
    },
  ]);
});

test('readBundleDir and readUnitResultsDir rethrow filesystem errors other than an absent directory', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'digest-notdir-'));
  const file = path.join(dir, 'a-file');
  writeFileSync(file, 'x');
  await assert.rejects(readBundleDir(file), { code: 'ENOTDIR' });
  await assert.rejects(readUnitResultsDir(file), { code: 'ENOTDIR' });
  assert.deepEqual(await readUnitResultsDir(path.join(dir, 'absent')), []);
});

test('renderDigest marks entries whose newest data comes from an earlier attempt', () => {
  const flaky = failureRecord({ status: 'flaky', retry: 1 });
  const body = renderDigest({
    runFailures: [],
    entries: [
      { record: failureRecord(), errorContextText: undefined, shardIndex: '3', attempt: 1 },
      { record: failureRecord(), errorContextText: undefined, shardIndex: '4', attempt: 2 },
      { record: flaky, errorContextText: undefined, shardIndex: '5', attempt: 1 },
    ],
    unitFailures: [
      {
        source: 'root vitest',
        specFile: 'a.test.ts',
        fullTitle: 'a',
        errorMessage: 'x',
        attempt: 1,
      },
    ],
    e2eResult: 'failure',
    runUrl: 'https://run/1',
    runAttempt: 2,
  });
  const note = '第 1 次运行的结果，之后的运行没有产出新结果';
  assert.ok(body.includes(`分片 3 · ${note}`));
  assert.doesNotMatch(body, /分片 4 · 第/);
  assert.ok(body.includes(`retry 1 · ${note}）`));
  assert.ok(body.includes(`root vitest · ${note}）`));
});

test('parseCliArgs requires the inputs every digest run needs', () => {
  const base = [
    '--bundles',
    'b',
    '--test-results',
    't',
    '--e2e-result',
    'failure',
    '--run-url',
    'https://run/1',
    '--run-attempt',
    '2',
  ];
  assert.equal(parseCliArgs(base).runAttempt, 2);
  assert.throws(() => parseCliArgs(base.slice(2)), /missing --bundles/);
  assert.throws(() => parseCliArgs([...base, '--ledger']), /missing --run-id/);
  assert.throws(() => parseCliArgs([...base, '--pr', '5']), /missing --repo/);
  assert.throws(() => parseCliArgs(base.slice(0, -2)), /missing --run-attempt/);
  assert.throws(
    () => parseCliArgs([...base.slice(0, -1), '0']),
    /--run-attempt is not a positive integer/,
  );
  assert.throws(() => parseCliArgs([...base, '--unknown', 'x']), /Unknown option/);
});

test('extractSnapshot pulls the yaml fence after the Page snapshot heading', () => {
  const snapshot = extractSnapshot(ERROR_CONTEXT);
  assert.match(snapshot, /heading "分配角色？"/);
  assert.match(snapshot, /button "取消"/);
  assert.equal(extractSnapshot('# Nothing here'), undefined);
  assert.equal(extractSnapshot(undefined), undefined);
});

test('extractCallLog reads the Call log list out of the error text', () => {
  const log = extractCallLog(ERROR_MESSAGE);
  assert.match(log, /- Expect "toBeVisible" with timeout 5000ms/);
  assert.match(log, /- waiting for getByTestId\('room-screen'\)/);
  // The Test info Name/Location lines are NOT a call log and must not leak in.
  assert.equal(extractCallLog(ERROR_CONTEXT.split('# Error details')[0]), undefined);
  assert.equal(extractCallLog('Error: plain failure without a log'), undefined);
  assert.equal(extractCallLog(undefined), undefined);
});

test('visual failures remain visible alongside green functional runs without approving partial renders', () => {
  const jobs = {
    e2e: { result: 'success' },
    'e2e-visual': {
      result: 'failure',
      outputs: { build: 'success', render: 'failure' },
    },
  };
  const input = {
    jobs,
    head: 'abc123',
    e2eResult: 'success',
    runUrl: 'https://run/1',
    entries: [],
    runFailures: [],
  };
  assert.equal(shouldPostNewComment(input), true);
  const body = renderDigest({
    ...input,
    entries: [
      {
        shardIndex: 'visual-webkit-iphone-1',
        record: failureRecord({
          specFile: 'e2e/visual/layout.spec.ts',
          line: 486,
          errorMessage: 'Expected: 391\nReceived: 402',
        }),
      },
    ],
  });
  for (const value of [
    'abc123',
    '布局几何',
    'layout.spec.ts:486',
    'Received: 402',
    'visual-diff-visual-webkit-iphone-1',
    '比较被阻断',
    '不得批准',
  ])
    assert.ok(body.includes(value), value);
  assert.doesNotMatch(body, /全部通过|同版完整候选/);
  jobs['e2e-visual'].outputs = {
    render: 'success',
    candidate: 'success',
    comparison: 'failure',
    differences: '2',
  };
  const drift = renderDigest(input);
  assert.match(drift, /像素差异：2 项 · visual-diff-review/);
  assert.doesNotMatch(drift, /比较被阻断/);
});

test('a visual shard cannot substitute for missing green functional evidence', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'digest-visual-'));
  writeAttempt(dir, 1, { 'failure-bundle-visual-390-1.json': bundleJson('visual-390-1', []) });
  await assert.rejects(
    readEvidence({ bundles: dir, testResults: dir, e2eResult: 'success' }),
    /no failure bundle/,
  );
});

test('renderDigest renders the green state when e2e passed with no records', () => {
  const body = renderDigest({
    runFailures: [],
    entries: [],
    e2eResult: 'success',
    runUrl: 'https://run/1',
  });
  assert.ok(body.startsWith(DIGEST_MARKER));
  assert.match(body, /✅ 本次 e2e 全部通过/);
  assert.match(body, /https:\/\/run\/1/);
});

test('renderDigest warns instead of claiming green when e2e failed without a bundle', () => {
  const body = renderDigest({
    runFailures: [],
    entries: [],
    e2eResult: 'failure',
    runUrl: 'https://run/1',
  });
  assert.match(body, /⚠️ e2e 结果为 failure/);
  assert.doesNotMatch(body, /全部通过/);
});

test('renderDigest separates hard failures from flaky and embeds snapshot + call log + shard', () => {
  const body = renderDigest({
    runFailures: [],
    entries: [
      { record: failureRecord(), errorContextText: ERROR_CONTEXT, shardIndex: '3' },
      {
        record: failureRecord({
          specFile: 'e2e/specs/drawguess.spec.ts',
          fullTitle: 'chromium › e2e/specs/drawguess.spec.ts › host starts',
          status: 'flaky',
          retry: 1,
          errorMessage: 'Error: timeout',
          attempts: [{ retry: 0, status: 'failed', errorMessage: 'Error: timeout' }],
        }),
        errorContextText: undefined,
        shardIndex: '5',
      },
    ],
    e2eResult: 'failure',
    runUrl: 'https://run/9',
  });
  assert.match(body, /❌ 1 条失败 · ⚠️ 1 条 flaky/);
  assert.match(body, /### ❌ `e2e\/specs\/avalon\.spec\.ts`/);
  assert.match(body, /来源：分片 3 · project chromium/);
  assert.match(body, /各次 attempt 错误：#0 `Error: first blow-up`/);
  assert.match(body, /页面快照（失败时刻）/);
  assert.match(body, /heading "分配角色？"/);
  assert.match(body, /调用日志（错误自带）/);
  assert.match(body, /Expect "toBeVisible" with timeout 5000ms/);
  assert.match(body, /附件：error-context、trace/);
  assert.match(body, /### ⚠️ Flaky/);
  assert.match(body, /drawguess\.spec\.ts/);
});

test('renderDigest leads with a warning, not a cross, when only flaky records exist', () => {
  const body = renderDigest({
    runFailures: [],
    entries: [
      {
        record: failureRecord({ status: 'flaky', errorMessage: 'Error: timeout', attempts: [] }),
        errorContextText: undefined,
        shardIndex: '1',
      },
    ],
    e2eResult: 'success',
    runUrl: 'https://run/2',
  });
  assert.match(body, /⚠️ 0 条失败 · ⚠️ 1 条 flaky/);
  assert.doesNotMatch(body, /❌ 0 条失败/);
});

test('renderDigest caps the comment body for pathological failure counts', () => {
  const entries = Array.from({ length: 400 }, (_, i) => ({
    record: failureRecord({ fullTitle: `t${i} ${'x'.repeat(300)}` }),
    errorContextText: ERROR_CONTEXT,
    shardIndex: '1',
  }));
  const body = renderDigest({
    runFailures: [],
    entries,
    e2eResult: 'failure',
    runUrl: 'https://run/1',
  });
  assert.ok(body.length <= 61_000, `length ${body.length}`);
  assert.match(body, /摘要超长已截断/);
});

test('findDigestComment locates the marked comment only', () => {
  assert.equal(
    findDigestComment([
      { id: 1, body: 'hello' },
      { id: 2, body: `${DIGEST_MARKER}\n## E2E 失败摘要` },
    ]),
    2,
  );
  assert.equal(findDigestComment([{ id: 1, body: 'hello' }]), null);
});

test('shouldPostNewComment: failures always post, green never creates a comment', () => {
  assert.equal(shouldPostNewComment({ runFailures: [], entries: [], e2eResult: 'success' }), false);
  assert.equal(shouldPostNewComment({ runFailures: [], entries: [], e2eResult: 'failure' }), true);
  assert.equal(
    shouldPostNewComment({
      runFailures: [],
      entries: [{ record: failureRecord() }],
      e2eResult: 'success',
    }),
    true,
  );
});

const JEST_JSON = JSON.stringify({
  testResults: [
    {
      name: '/home/runner/work/WerewolfGameJudge/WerewolfGameJudge/src/__tests__/alpha.test.ts',
      status: 'failed',
      message: '',
      assertionResults: [
        {
          fullName: 'alpha does the thing',
          title: 'does the thing',
          status: 'failed',
          failureMessages: [
            'Error: expected 1 to be 2\n    at Object.<anonymous> (alpha.test.ts:3:5)',
          ],
        },
        {
          fullName: 'alpha passes fine',
          title: 'passes fine',
          status: 'passed',
          failureMessages: [],
        },
      ],
    },
    {
      name: '/home/runner/work/WerewolfGameJudge/WerewolfGameJudge/src/__tests__/beta.test.ts',
      status: 'failed',
      message: 'Test suite failed to run\n\n  Cannot find module ./missing',
      assertionResults: [],
    },
    {
      name: '/home/runner/work/WerewolfGameJudge/WerewolfGameJudge/src/__tests__/gamma.test.ts',
      status: 'passed',
      message: '',
      assertionResults: [
        { fullName: 'gamma ok', title: 'ok', status: 'passed', failureMessages: [] },
      ],
    },
  ],
});

test('parseUnitResults: failed assertions + failed suites, paths relativized', () => {
  const entries = parseUnitResults(JEST_JSON, 'root vitest');
  assert.equal(entries.length, 2);
  assert.equal(entries[0].specFile, 'src/__tests__/alpha.test.ts');
  assert.equal(entries[0].fullTitle, 'alpha does the thing');
  assert.equal(entries[0].errorMessage, 'Error: expected 1 to be 2');
  assert.equal(entries[0].source, 'root vitest');
  assert.equal(entries[1].fullTitle, '(suite failed to run)');
  assert.equal(entries[1].errorMessage, 'Test suite failed to run');
  assert.throws(
    () => parseUnitResults('not json', 'root vitest'),
    /root vitest results are not valid JSON/,
  );
  assert.throws(
    () => parseUnitResults('{}', 'root vitest'),
    /root vitest results have no testResults array/,
  );
  assert.throws(
    () => parseUnitResults('{"testResults": [{"name": "a", "status": "failed"}]}', 'root vitest'),
    /root vitest results testResults\[0\] is not a vitest suite result/,
  );
  assert.throws(
    () =>
      parseUnitResults(
        '{"testResults": [{"name": "a", "status": "failed", "message": "", "assertionResults": [{"status": "failed"}]}]}',
        'root vitest',
      ),
    /testResults\[0\]\.assertionResults\[0\] is not a vitest test result/,
  );
});

test('renderDigest: unit failures get their own section under the unit caliber', () => {
  const unitFailures = parseUnitResults(JEST_JSON, 'root vitest');
  const body = renderDigest({
    runFailures: [],
    entries: [],
    e2eResult: 'success',
    runUrl: 'https://example/run/1',
    unitFailures,
  });
  assert.ok(body.includes('🧪 2 条单测失败'));
  assert.ok(body.includes('### 🧪 单测失败（2 条）'));
  assert.ok(body.includes('`src/__tests__/alpha.test.ts` — alpha does the thing（root vitest）'));
  assert.equal(
    shouldPostNewComment({ runFailures: [], entries: [], e2eResult: 'success', unitFailures }),
    true,
  );
  // The e2e-only rendering is untouched when there are no unit failures.
  const e2eOnly = renderDigest({
    runFailures: [],
    entries: [{ record: failureRecord(), errorContextText: ERROR_CONTEXT }],
    e2eResult: 'failure',
    runUrl: 'https://example/run/1',
  });
  assert.ok(e2eOnly.includes('1 条失败'));
  assert.ok(!e2eOnly.includes('单测失败'));
});

function flakyEntry() {
  return {
    record: failureRecord({
      specFile: 'e2e/specs/werewolf.spec.ts',
      fullTitle: 'chromium › werewolf › night falls',
      status: 'flaky',
    }),
  };
}

function applyLedger(existingBody, additions, overrides = {}) {
  return updateLedger({
    existingBody,
    additions,
    today: '2026-10-19',
    runId: '1001',
    runUrl: 'https://example/run/1001',
    ...overrides,
  });
}

test('updateLedger: creates the ledger from the first additions', () => {
  const additions = [
    ...e2eLedgerAdditions([flakyEntry()]),
    ...unitLedgerAdditions(parseUnitResults(JEST_JSON, 'root vitest')),
  ];
  const result = applyLedger(undefined, additions);
  assert.ok(result);
  assert.ok(result.body.startsWith(LEDGER_MARKER));
  assert.equal(result.rows.length, 3);
  const state = parseLedgerState(result.body);
  assert.equal(state.length, 3);
  assert.ok(state.every((row) => row.count === 1 && row.firstSeen === '2026-10-19'));
  // Calibers stay separate rows: e2e flaky vs unit failure.
  assert.ok(state.some((row) => row.source === 'e2e' && row.kind === 'flaky'));
  assert.ok(state.some((row) => row.source === 'root vitest' && row.kind === 'failure'));
  assert.ok(result.body.includes('## 活跃条目'));
});

test('updateLedger: no issue and no additions -> null (green push creates nothing)', () => {
  assert.equal(applyLedger(undefined, []), null);
});

test('updateLedger: increments across runs, dedupes within a run, idempotent per run', () => {
  const additions = e2eLedgerAdditions([flakyEntry(), flakyEntry()]);
  const first = applyLedger(undefined, additions);
  assert.equal(first.rows[0].count, 1);
  // Same input again (same runId): nothing changes, byte-identical body.
  const again = applyLedger(first.body, additions);
  assert.equal(again.changed, false);
  assert.equal(again.body, first.body);
  // A new run with the same failure increments.
  const next = applyLedger(first.body, additions, {
    today: '2026-10-20',
    runId: '1002',
    runUrl: 'https://example/run/1002',
  });
  assert.equal(next.rows[0].count, 2);
  assert.equal(next.rows[0].firstSeen, '2026-10-19');
  assert.equal(next.rows[0].lastSeen, '2026-10-20');
});

test('updateLedger: silence migration after 14 days and reactivation', () => {
  const additions = e2eLedgerAdditions([flakyEntry()]);
  const first = applyLedger(undefined, additions);
  // 14 days later: still active (silence requires MORE than 14 days).
  const day14 = applyLedger(first.body, [], { today: '2026-11-02' });
  const activeSection = day14.body.split('## 已静默')[0];
  assert.ok(activeSection.includes('werewolf.spec.ts'));
  // 15 days later with no new occurrence: moves to the silenced section.
  const day15 = applyLedger(first.body, [], { today: '2026-11-03' });
  const silencedSection = day15.body.split('## 已静默')[1];
  assert.ok(silencedSection.includes('werewolf.spec.ts'));
  // Reappearing reactivates it with its history preserved.
  const back = applyLedger(day15.body, additions, {
    today: '2026-11-10',
    runId: '2001',
    runUrl: 'https://example/run/2001',
  });
  assert.equal(back.rows[0].count, 2);
  assert.equal(back.rows[0].firstSeen, '2026-10-19');
  assert.ok(back.body.split('## 已静默')[0].includes('werewolf.spec.ts'));
});

test('renderLedgerBody and parseLedgerState round-trip', () => {
  const additions = [
    ...e2eLedgerAdditions([flakyEntry()]),
    ...e2eLedgerAdditions([{ record: failureRecord() }]),
  ];
  const result = applyLedger(undefined, additions);
  const state = parseLedgerState(result.body);
  assert.equal(state.length, 2);
  assert.equal(renderLedgerBody(state, '2026-10-19'), result.body);
  assert.deepEqual(parseLedgerState('no marker here'), []);
  assert.deepEqual(parseLedgerState(`${LEDGER_MARKER}\nno state`), []);
});

test('updateLedger: a title containing --> cannot truncate the embedded state', () => {
  const additions = [
    {
      source: 'e2e',
      specFile: 'e2e/specs/markdown.spec.ts',
      fullTitle: 'renders an arrow --> inside a comment',
      kind: 'failure',
    },
  ];
  const first = applyLedger(undefined, additions);
  const state = parseLedgerState(first.body);
  assert.equal(state.length, 1);
  assert.equal(state[0].fullTitle, 'renders an arrow --> inside a comment');
  // The next run still sees the history and increments instead of wiping.
  const next = applyLedger(first.body, additions, {
    today: '2026-10-20',
    runId: '1002',
    runUrl: 'https://example/run/1002',
  });
  assert.equal(next.rows.length, 1);
  assert.equal(next.rows[0].count, 2);
  // A trailing newline on the stored body (GitHub round-trip) is tolerated.
  assert.equal(parseLedgerState(`${first.body}\n`).length, 1);
});

test('parseLedgerState: a corrupt embedded state throws instead of resetting', () => {
  const corrupt = `${LEDGER_MARKER}\n# t\n\n<!-- ledger-state: {not json} -->`;
  assert.throws(() => parseLedgerState(corrupt), /corrupt/);
  assert.throws(() => applyLedger(corrupt, e2eLedgerAdditions([flakyEntry()])), /corrupt/);
});

test('updateLedger throws without a run identity', () => {
  const additions = e2eLedgerAdditions([flakyEntry()]);
  assert.throws(
    () => applyLedger(undefined, additions, { runId: '', runUrl: '' }),
    /run id and run url/,
  );
});

test('parseLedgerState throws on a malformed row instead of dropping it', () => {
  const body = applyLedger(undefined, e2eLedgerAdditions([flakyEntry()])).body;
  const broken = body.replace('"count":1', '"count":"1"');
  assert.notEqual(broken, body);
  assert.throws(() => parseLedgerState(broken), /ledger state row 0 is malformed/);
});

test('findLedgerIssue matches title + marker and skips pull requests', () => {
  const ledgerBody = applyLedger(undefined, e2eLedgerAdditions([flakyEntry()])).body;
  const found = findLedgerIssue([
    { number: 1, title: 'other', body: ledgerBody },
    { number: 2, title: LEDGER_TITLE, body: ledgerBody, pull_request: { url: 'x' } },
    { number: 3, title: LEDGER_TITLE, body: ledgerBody },
  ]);
  assert.equal(found.number, 3);
  assert.equal(findLedgerIssue([{ number: 1, title: 'other', body: 'x' }]), null);
});

test('findLedgerIssue keeps the oldest ledger and reports duplicates', () => {
  const ledgerBody = applyLedger(undefined, e2eLedgerAdditions([flakyEntry()])).body;
  const warnings = [];
  const found = findLedgerIssue(
    [
      { number: 292, state: 'open', title: LEDGER_TITLE, body: ledgerBody },
      { number: 220, state: 'open', title: LEDGER_TITLE, body: ledgerBody },
      { number: 150, state: 'closed', title: LEDGER_TITLE, body: ledgerBody },
    ],
    (message) => warnings.push(message),
  );
  assert.equal(found.number, 150);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /#220, #292/);
  assert.match(warnings[0], /using #150/);
});

test('findLedgerIssue stays quiet once duplicates are closed', () => {
  const ledgerBody = applyLedger(undefined, e2eLedgerAdditions([flakyEntry()])).body;
  const warnings = [];
  const found = findLedgerIssue(
    [
      { number: 292, state: 'closed', title: LEDGER_TITLE, body: ledgerBody },
      { number: 220, state: 'open', title: LEDGER_TITLE, body: ledgerBody },
    ],
    (message) => warnings.push(message),
  );
  assert.equal(found.number, 220);
  assert.deepEqual(warnings, []);
});

test('readEvidence passes every kind of evidence through and fails a successful e2e result that read no bundle', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'digest-evidence-'));
  const absent = path.join(dir, 'absent');
  const absentUnits = path.join(dir, 'absent-units');
  await assert.rejects(
    readEvidence({ bundles: absent, testResults: absentUnits, e2eResult: 'success' }),
    (error) =>
      error.message.startsWith(
        `[failure-digest] e2e result is success but ${absent} holds no failure bundle;`,
      ),
  );
  // A failed e2e run may have shards that never reached their tests, so no bundle is legitimate.
  assert.deepEqual(
    await readEvidence({ bundles: absent, testResults: absent, e2eResult: 'failure' }),
    {
      entries: [],
      runFailures: [],
      unitFailures: [],
    },
  );
  // Each kind of evidence is passed through: a test failure, a shard that failed outside any
  // test, and a unit failure.
  const bundles = path.join(dir, 'bundles');
  const testResults = path.join(dir, 'units');
  writeAttempt(bundles, 1, {
    'failure-bundle-1.json': bundleJson('1', [failureRecord({ errorContextFile: undefined })]),
    'failure-bundle-2.json': bundleJson('2', [], 'failed'),
  });
  writeAttempt(testResults, 1, {
    'test-results-root-1.json': {
      testResults: [
        {
          name: '/repo/contracts/a.test.ts',
          status: 'failed',
          message: '',
          assertionResults: [
            { status: 'failed', fullName: 'a fails', failureMessages: ['Error: x'] },
          ],
        },
      ],
    },
    'test-results-engine-1.json': { testResults: [] },
    'test-results-web-1.json': { testResults: [] },
  });
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  onTestFinished(() => log.mockRestore());
  // A successful e2e result that read bundles returns them.
  const evidence = await readEvidence({ bundles, testResults, e2eResult: 'success' });
  assert.deepEqual(
    evidence.entries.map(({ shardIndex, attempt }) => ({ shardIndex, attempt })),
    [{ shardIndex: '1', attempt: 1 }],
  );
  assert.deepEqual(evidence.runFailures, [{ shardIndex: '2', runStatus: 'failed', attempt: 1 }]);
  assert.deepEqual(
    evidence.unitFailures.map(({ fullTitle, attempt }) => ({ fullTitle, attempt })),
    [{ fullTitle: 'a fails', attempt: 1 }],
  );
  // A failed e2e result passes the same evidence through.
  assert.deepEqual(await readEvidence({ bundles, testResults, e2eResult: 'failure' }), evidence);
});

test('renderDigest names the shards that failed outside any test when nothing else failed', () => {
  const body = renderDigest({
    entries: [],
    runFailures: [{ shardIndex: '6', runStatus: 'interrupted', attempt: 1 }],
    e2eResult: 'failure',
    runUrl: 'https://run/1',
    runAttempt: 1,
  });
  assert.match(body, /🛑 1 个分片在测试之外失败/);
  assert.match(body, /分片 6：Playwright 运行状态 interrupted，没有失败的测试/);
});
