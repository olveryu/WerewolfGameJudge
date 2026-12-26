#!/usr/bin/env node
/**
 * E2E failure digest.
 *
 * Reads every failure bundle produced by e2e/reporters/failureBundle.ts in a
 * directory (the failure-digest CI job downloads all failure-bundle-*
 * artifacts into one place) and maintains ONE comment on the PR: failures
 * with their error, error-context page snapshot and step log, flaky tests
 * called out separately, or a green check when the e2e job passed.
 *
 * Usage (CI):
 *   GH_TOKEN=<token> node scripts/e2e-failure-digest.mjs \
 *     --bundles failure-bundles-in --pr 212 --repo owner/name \
 *     --run-url https://github.com/owner/name/actions/runs/123 \
 *     --e2e-result failure
 *
 * Without --pr it runs summary-only (push-to-main and fork PRs): the digest is appended
 * to $GITHUB_STEP_SUMMARY when that variable is set. Either way, a green
 * result never CREATES a PR comment — it only updates an existing one.
 *
 * Unit-test results (--test-results <dir> with vitest JSON files named
 * test-results-{root,engine,web,api}-<shard>.json) join the same digest: their
 * failures are listed in their own section. The parser reads vitest's JSON
 * reporter shape (testResults -> assertionResults).
 *
 * With --ledger (push-to-main only) the script also maintains the rolling
 * flake-ledger issue: e2e flaky/failure entries plus unit failures,
 * aggregated per test in the issue body (see updateLedger). Record-only —
 * it never opens/closes other issues and never mentions anyone.
 *
 * The pure rendering functions are exported for scripts/e2e-failure-digest.test.mjs.
 */
import { appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

import { describeSelection, latestAttemptFiles } from './lib/latestAttempt.mjs';

export const DIGEST_MARKER = '<!-- e2e-failure-digest -->';
export const LEDGER_MARKER = '<!-- flake-ledger -->';
export const LEDGER_TITLE = 'Flake 台账（自动记账）';
const LEDGER_STATE_PREFIX = '<!-- ledger-state: ';
const SILENCE_DAYS = 14;
const MAX_SILENCED_ROWS = 100;
const MAX_COMMENT_CHARS = 60_000;
const MAX_ERROR_LINES = 30;
const MAX_SNAPSHOT_LINES = 40;
const MAX_LOG_LINES = 20;

/**
 * Parse one failure-bundle JSON text. The bundle is written by our own
 * reporter on every run, so anything that is not a bundle is a producer bug
 * and throws with the source name rather than reading as "no failures".
 */
export function parseBundle(text, source) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`[failure-digest] ${source} is not valid JSON`, { cause: error });
  }
  if (!parsed || !Array.isArray(parsed.failures)) {
    throw new Error(`[failure-digest] ${source} has no failures array`);
  }
  if (typeof parsed.shardIndex !== 'string') {
    throw new Error(`[failure-digest] ${source} has no shardIndex`);
  }
  if (!RUN_STATUSES.includes(parsed.runStatus)) {
    throw new Error(
      `[failure-digest] ${source} has runStatus ${JSON.stringify(parsed.runStatus)}, expected one of ${RUN_STATUSES.join(', ')}`,
    );
  }
  parsed.failures.forEach((record, index) =>
    assertFailureRecord(record, `${source} failures[${index}]`),
  );
  return parsed;
}

/** Playwright's FullResult['status'] values. */
const RUN_STATUSES = ['passed', 'failed', 'timedout', 'interrupted'];

const RECORD_FIELDS = {
  specFile: 'string',
  fullTitle: 'string',
  projectName: 'string',
  status: 'string',
  retry: 'number',
  durationMs: 'number',
  errorMessage: 'string',
};
const OPTIONAL_RECORD_FIELDS = { errorStack: 'string', errorContextFile: 'string', line: 'number' };

/** The fields the digest reads, as e2e/reporters/failureBundle.ts writes them. */
function assertFailureRecord(record, where) {
  if (record === null || typeof record !== 'object') {
    throw new Error(`[failure-digest] ${where} is not an object`);
  }
  for (const [field, type] of Object.entries(RECORD_FIELDS)) {
    if (typeof record[field] !== type) {
      throw new Error(`[failure-digest] ${where}.${field} is not a ${type}`);
    }
  }
  for (const [field, type] of Object.entries(OPTIONAL_RECORD_FIELDS)) {
    if (record[field] !== undefined && typeof record[field] !== type) {
      throw new Error(`[failure-digest] ${where}.${field} is not a ${type}`);
    }
  }
  if (!Array.isArray(record.attempts) || !Array.isArray(record.attachments)) {
    throw new Error(`[failure-digest] ${where} lacks the attempts or attachments array`);
  }
}

/**
 * Extract the page snapshot YAML from a Playwright error-context document
 * (the section after the `# Page snapshot` heading, in its ```yaml fence).
 */
export function extractSnapshot(errorContextText) {
  if (!errorContextText) {
    return undefined;
  }
  const heading = errorContextText.indexOf('# Page snapshot');
  if (heading === -1) {
    return undefined;
  }
  const rest = errorContextText.slice(heading);
  const fenceStart = rest.indexOf('```yaml');
  if (fenceStart === -1) {
    return undefined;
  }
  const bodyStart = rest.indexOf('\n', fenceStart) + 1;
  const fenceEnd = rest.indexOf('```', bodyStart);
  if (fenceEnd === -1) {
    return undefined;
  }
  const lines = rest.slice(bodyStart, fenceEnd).split('\n');
  const kept = lines.slice(0, MAX_SNAPSHOT_LINES);
  if (lines.length > MAX_SNAPSHOT_LINES) {
    kept.push(`… (${lines.length - MAX_SNAPSHOT_LINES} more lines in the error-context file)`);
  }
  return kept.join('\n').trimEnd();
}

/**
 * Extract the Playwright call log from an error message/stack. Playwright
 * embeds it in the error text itself, as an indented `- ` list under a
 * `Call log:` line — it is NOT a section of the error-context document
 * (whose sections are Test info / Error details / Page snapshot / Test
 * source). Returns undefined when the error carries no call log.
 */
export function extractCallLog(errorText) {
  if (!errorText) {
    return undefined;
  }
  const lines = errorText.split('\n');
  const start = lines.findIndex((l) => l.trim() === 'Call log:');
  if (start === -1) {
    return undefined;
  }
  const collected = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const match = /^\s+-\s+(.*)$/.exec(lines[i]);
    if (!match) {
      break;
    }
    collected.push(`- ${match[1]}`);
  }
  if (collected.length === 0) {
    return undefined;
  }
  return collected.slice(-MAX_LOG_LINES).join('\n');
}

function firstLine(text) {
  return text.split('\n').find((l) => l.trim().length > 0) ?? 'Unknown error';
}

function errorExcerpt(record) {
  const source = record.errorStack ?? record.errorMessage;
  const lines = source.split('\n').slice(0, MAX_ERROR_LINES);
  return lines.join('\n');
}

function inlineCode(text) {
  return `\`${text.replace(/`/g, "'")}\``;
}

function renderFailure({ record, errorContextText, shardIndex, attempt }, runAttempt) {
  const lines = [];
  lines.push(`### ❌ \`${record.specFile}\` — ${record.fullTitle}`);
  const visual = record.specFile.startsWith('e2e/visual/');
  const category = /aria|accessible|focus|reachability|无障碍/i.test(record.errorMessage)
    ? '可访问性'
    : visual &&
        /layout\.spec|viewports\.spec/.test(record.specFile) &&
        /expect|overlap|bounds|clipped/i.test(record.errorMessage)
      ? '布局几何'
      : visual
        ? '截图渲染'
        : '产品行为';
  lines.push(
    `- 分类（初筛）：${category} · ${inlineCode(`${record.specFile}:${record.line ?? '?'}`)} · ${visual ? `visual-diff-${shardIndex}` : 'playwright-report'}`,
  );
  for (const line of record.errorMessage
    .split('\n')
    .filter((line) => /^(Expected|Received|Actual)/i.test(line.trim()))
    .slice(0, 2)) {
    lines.push(`- ${inlineCode(line.slice(0, 240))}`);
  }
  lines.push(
    `- 状态：${record.status}（retry ${record.retry}）· ${Math.round(record.durationMs / 100) / 10}s`,
  );
  const origin = [`分片 ${shardIndex}`];
  if (isOlderAttempt(attempt, runAttempt)) {
    origin.push(olderAttemptText(attempt));
  }
  if (record.projectName) {
    origin.push(`project ${record.projectName}`);
  }
  lines.push(`- 来源：${origin.join(' · ')}`);
  lines.push(`- 错误：${inlineCode(firstLine(record.errorMessage))}`);
  const attemptErrors = record.attempts.filter((a) => a.errorMessage);
  if (attemptErrors.length > 1) {
    lines.push(
      `- 各次 attempt 错误：${attemptErrors.map((a) => `#${a.retry} ${inlineCode(firstLine(a.errorMessage))}`).join('；')}`,
    );
  }
  const attachmentNames = record.attachments.map((a) => a.name);
  if (attachmentNames.length > 0) {
    lines.push(`- 附件：${attachmentNames.join('、')}`);
  }
  const snapshot = extractSnapshot(errorContextText);
  const callLog = extractCallLog(record.errorStack ?? record.errorMessage);
  lines.push('');
  lines.push('<details><summary>错误详情 / 页面快照 / 调用日志</summary>');
  lines.push('');
  lines.push('````');
  lines.push(errorExcerpt(record));
  lines.push('````');
  if (snapshot) {
    lines.push('');
    lines.push('页面快照（失败时刻）:');
    lines.push('');
    lines.push('````yaml');
    lines.push(snapshot);
    lines.push('````');
  }
  if (callLog) {
    lines.push('');
    lines.push('调用日志（错误自带）:');
    lines.push('');
    lines.push('````');
    lines.push(callLog);
    lines.push('````');
  }
  lines.push('');
  lines.push('</details>');
  return lines.join('\n');
}

function relativizeTestPath(name) {
  const match = /\/(packages|src|e2e|apps)\//.exec(name);
  return match ? name.slice(match.index + 1) : name;
}

/**
 * Parse one vitest JSON results file into unit-failure entries:
 * [{ source, specFile, fullTitle, errorMessage }] (vitest's JSON reporter
 * shape: testResults -> assertionResults). A suite that failed to run
 * (status failed, no failed assertion) yields one entry of its own. Unit
 * tests have no retries, so these entries are always the "failure" caliber.
 */
export function parseUnitResults(text, source) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`[failure-digest] ${source} results are not valid JSON`, { cause: error });
  }
  if (!parsed || !Array.isArray(parsed.testResults)) {
    throw new Error(`[failure-digest] ${source} results have no testResults array`);
  }
  const entries = [];
  parsed.testResults.forEach((suite, index) =>
    assertUnitSuite(suite, `${source} results testResults[${index}]`),
  );
  for (const suite of parsed.testResults) {
    const specFile = relativizeTestPath(suite.name);
    const failedAssertions = suite.assertionResults.filter((a) => a.status === 'failed');
    for (const assertion of failedAssertions) {
      entries.push({
        source,
        specFile,
        fullTitle: assertion.fullName,
        errorMessage: firstLine(assertion.failureMessages.join('\n')),
      });
    }
    if (suite.status === 'failed' && failedAssertions.length === 0) {
      entries.push({
        source,
        specFile,
        fullTitle: '(suite failed to run)',
        errorMessage: firstLine(suite.message),
      });
    }
  }
  return entries;
}

/** The fields of vitest's JSON reporter output that the digest reads. */
function assertUnitSuite(suite, where) {
  if (
    suite === null ||
    typeof suite !== 'object' ||
    typeof suite.name !== 'string' ||
    typeof suite.status !== 'string' ||
    typeof suite.message !== 'string' ||
    !Array.isArray(suite.assertionResults)
  ) {
    throw new Error(`[failure-digest] ${where} is not a vitest suite result`);
  }
  suite.assertionResults.forEach((assertion, index) => {
    if (
      assertion === null ||
      typeof assertion !== 'object' ||
      typeof assertion.status !== 'string' ||
      typeof assertion.fullName !== 'string' ||
      !Array.isArray(assertion.failureMessages)
    ) {
      throw new Error(
        `[failure-digest] ${where}.assertionResults[${index}] is not a vitest test result`,
      );
    }
  });
}

/**
 * Unit-result files: `test-results-<suite>-<shard>.json`. `job` names the CI
 * job that runs the suite, so suites of one job share an attempt history.
 */
const UNIT_SUITES = {
  root: { source: 'root vitest', job: 'test-root' },
  engine: { source: 'game-engine vitest', job: 'test-root' },
  web: { source: 'web vitest', job: 'test-web' },
  api: { source: 'api-worker vitest', job: 'test-api-worker' },
};
const UNIT_FILE = /^test-results-([a-z]+)-(\d+)\.json$/;

/**
 * The highest-attempt copy of every file in a merged by-pattern download (see
 * scripts/lib/latestAttempt.mjs) that `include` accepts, logged per file.
 */
async function readLatestFiles(dir, include = () => true) {
  const selection = new Map([...(await latestAttemptFiles(dir))].filter(([name]) => include(name)));
  for (const line of describeSelection(selection)) {
    console.log(line);
  }
  return [...selection].map(([name, selected]) => ({ name, ...selected }));
}

/**
 * Read the downloaded unit-result artifacts into entries tagged with their
 * attempt. A job re-run runs all of its suites again, so a suite whose newest
 * results are older than the newest attempt of its job wrote none on that
 * attempt (it crashed before its reporter ran): it is reported as such
 * instead of showing the older attempt's results.
 */
export async function readUnitResultsDir(dir) {
  const files = (await readLatestFiles(dir)).map(({ name, attempt, file }) => {
    const match = UNIT_FILE.exec(name);
    const suite = match ? UNIT_SUITES[match[1]] : undefined;
    if (!suite) {
      throw new Error(`[failure-digest] unknown unit-result file ${file}`);
    }
    return { ...suite, jobRun: `${suite.job} ${match[2]}`, attempt, file };
  });
  const newestJobAttempt = new Map();
  for (const { jobRun, attempt } of files) {
    newestJobAttempt.set(jobRun, Math.max(attempt, newestJobAttempt.get(jobRun) ?? 0));
  }
  const entries = [];
  for (const { source, jobRun, attempt, file } of files) {
    const jobAttempt = newestJobAttempt.get(jobRun);
    if (attempt < jobAttempt) {
      entries.push({
        source,
        specFile: path.basename(file),
        fullTitle: `(no results on attempt ${jobAttempt})`,
        errorMessage: `${jobRun} ran again on attempt ${jobAttempt} without uploading this suite's results; see that job's log`,
        attempt: jobAttempt,
      });
      continue;
    }
    for (const unit of parseUnitResults(await readFile(file, 'utf8'), source)) {
      entries.push({ ...unit, attempt });
    }
  }
  return entries;
}

function stageSummary(jobs, head, runUrl) {
  const visual = jobs['e2e-visual'];
  const { build, render, candidate, comparison, differences } = visual.outputs;
  const status = (value) => (!value || value === 'skipped' ? '未跑或无结果' : value);
  const lines = [
    `版本 ${inlineCode(head)} · [运行与证据](${runUrl})`,
    `功能 ${status(jobs.e2e.result)} · 视觉 ${visual.result}：构建 ${status(build)} → 渲染/几何 ${status(render)} → 完整候选 ${status(candidate)} → 像素比较 ${status(comparison)}`,
  ];
  if (candidate !== 'success')
    lines.push('⛔ 未确认完整候选，比较被阻断。成功分片的文件变化仅供诊断，不得批准或更新。');
  else {
    lines.push('同版完整候选：visual-baselines（复用前须审阅，不自动批准）。');
    if (Number(differences) > 0)
      lines.push(`截图像素差异：${differences} 项 · visual-diff-review（预期 / 实际 / 差异）`);
    else if (comparison !== 'success') lines.push('比较未完成或基础设施异常，不能判定像素结果。');
  }
  for (const [name, job] of Object.entries(jobs)) {
    if (job.result !== 'success')
      lines.push(`- ${name}: ${status(job.result)}（无测试记录时查构建、基础设施或上游阻断）`);
  }
  return [...lines, ''];
}

/** Render one run's stage outcomes, hard failures, flakes and unit failures. */
export function renderDigest({
  entries,
  runFailures,
  e2eResult,
  runUrl,
  runAttempt,
  unitFailures = [],
  jobs,
  head,
}) {
  const failures = entries.filter((e) => e.record.status !== 'flaky');
  const flaky = entries.filter((e) => e.record.status === 'flaky');
  const parts = [DIGEST_MARKER, '## E2E 失败摘要', ''];
  if (jobs) parts.push(...stageSummary(jobs, head, runUrl));
  const noTestRecord = `⚠️ e2e 结果为 ${e2eResult}，但没有分片记录到失败的测试——失败在测试运行之外（构建、迁移、镜像拉取，或分片没跑到测试步），先看 [run 日志](${runUrl})。`;
  if (
    failures.length === 0 &&
    flaky.length === 0 &&
    runFailures.length === 0 &&
    unitFailures.length === 0
  ) {
    parts.push(
      e2eResult === 'success'
        ? jobs
          ? '功能 E2E 通过。'
          : `✅ 本次 e2e 全部通过。（[run](${runUrl})）`
        : noTestRecord,
    );
    return parts.join('\n');
  }
  const failed = failures.length > 0 || runFailures.length > 0 || unitFailures.length > 0;
  const summary = [
    `${failures.length} 条${unitFailures.length > 0 ? ' e2e ' : ''}失败`,
    ...(runFailures.length > 0 ? [`🛑 ${runFailures.length} 个分片在测试之外失败`] : []),
    ...(flaky.length > 0 ? [`⚠️ ${flaky.length} 条 flaky（重试后通过）`] : []),
    ...(unitFailures.length > 0 ? [`🧪 ${unitFailures.length} 条单测失败`] : []),
  ];
  parts.push(
    `${failed ? '❌' : '⚠️'} ${summary.join(' · ')}（[run](${runUrl}) · trace 在同 run 的 playwright-report / blob-report artifact 里）`,
    '',
  );
  if (
    e2eResult !== 'success' &&
    !entries.some(({ record }) => !record.specFile.startsWith('e2e/visual/')) &&
    !runFailures.some(({ shardIndex }) => !shardIndex.startsWith('visual-'))
  ) {
    parts.push(noTestRecord, '');
  }
  if (runFailures.length > 0) {
    parts.push('### 🛑 分片在测试之外失败', '');
    for (const run of runFailures) {
      parts.push(
        `- 分片 ${run.shardIndex}：Playwright 运行状态 ${run.runStatus}，没有失败的测试（多半是 webServer / globalSetup / worker 崩溃），看该分片 job 日志${olderAttemptNote(run.attempt, runAttempt)}`,
      );
    }
    parts.push('');
  }
  for (const entry of failures) {
    parts.push(renderFailure(entry, runAttempt), '');
  }
  if (flaky.length > 0) {
    parts.push('### ⚠️ Flaky（重试后通过）', '');
    for (const entry of flaky) {
      parts.push(
        `- \`${entry.record.specFile}\` — ${entry.record.fullTitle}（retry ${entry.record.retry}${olderAttemptNote(entry.attempt, runAttempt)}）：${inlineCode(firstLine(entry.record.errorMessage))}`,
      );
    }
    parts.push('');
  }
  if (unitFailures.length > 0) {
    parts.push(`### 🧪 单测失败（${unitFailures.length} 条）`, '');
    for (const unit of unitFailures) {
      parts.push(
        `- \`${unit.specFile}\` — ${unit.fullTitle}（${unit.source}${olderAttemptNote(unit.attempt, runAttempt)}）：${inlineCode(unit.errorMessage)}`,
      );
    }
    parts.push('');
  }
  let body = parts.join('\n');
  if (body.length > MAX_COMMENT_CHARS) {
    body = `${body.slice(0, MAX_COMMENT_CHARS)}\n\n…（摘要超长已截断，完整证据在 failure-bundle artifact 里）`;
  }
  return body;
}

function olderAttemptText(attempt) {
  return `第 ${attempt} 次运行的结果，之后的运行没有产出新结果`;
}

/** Whether a result comes from an earlier attempt than the current run attempt. */
function isOlderAttempt(attempt, runAttempt) {
  return attempt < runAttempt;
}

function olderAttemptNote(attempt, runAttempt) {
  return isOlderAttempt(attempt, runAttempt) ? ` · ${olderAttemptText(attempt)}` : '';
}

/** Find the digest comment id in a list of { id, body } comments. */
export function findDigestComment(comments) {
  const found = comments.find((c) => typeof c.body === 'string' && c.body.includes(DIGEST_MARKER));
  return found ? found.id : null;
}

/** Read a merged bundle directory into digest entries. */
export async function readBundleDir(dir) {
  const entries = [];
  const runFailures = [];
  // Error-context files sit under contexts/ next to the bundle JSON and are
  // read from the attempt of their bundle, so only bundles are selected.
  const bundles = await readLatestFiles(dir, (name) => !name.includes(path.sep));
  let bundleCount = 0;
  for (const { attempt, attemptDir, file } of bundles) {
    const bundle = parseBundle(await readFile(file, 'utf8'), file);
    if (!bundle.shardIndex.startsWith('visual-')) bundleCount++;
    for (const record of bundle.failures) {
      // The error-context file ships in the same attempt as its bundle.
      const errorContextText = record.errorContextFile
        ? await readFile(path.join(attemptDir, record.errorContextFile), 'utf8')
        : undefined;
      entries.push({ record, errorContextText, shardIndex: bundle.shardIndex, attempt });
    }
    // Flaky tests do not fail a run, so a failed run whose only records are
    // flaky (or none) failed outside any test.
    const failedTests = bundle.failures.filter((record) => record.status !== 'flaky');
    if (bundle.runStatus !== 'passed' && failedTests.length === 0) {
      runFailures.push({ shardIndex: bundle.shardIndex, runStatus: bundle.runStatus, attempt });
    }
  }
  return { entries, runFailures, bundleCount };
}

/**
 * A successful e2e result means every shard ran its tests and uploaded a
 * bundle (if-no-files-found: error), so reading none means the digest reads
 * the wrong directory; reporting "no failures" from it would hide evidence.
 */
function assertBundlesRead({ bundleCount, e2eResult, dir }) {
  if (e2eResult === 'success' && bundleCount === 0) {
    throw new Error(
      `[failure-digest] e2e result is success but ${dir} holds no failure bundle; every shard that ran tests uploads one, so --bundles does not point at the downloaded bundles`,
    );
  }
}

/** Read the bundles and unit results a digest renders, failing a successful e2e result that read no bundle. */
export async function readEvidence({ bundles, testResults, e2eResult }) {
  const { entries, runFailures, bundleCount } = await readBundleDir(bundles);
  assertBundlesRead({ bundleCount, e2eResult, dir: bundles });
  const unitFailures = await readUnitResultsDir(testResults);
  return { entries, runFailures, unitFailures };
}

/** Ledger row identity: source + caliber + spec + title. Flaky and failure
 * occurrences of the same test are separate rows — the calibers never mix. */
export function ledgerKey({ source, kind, specFile, fullTitle }) {
  return `${source}|${kind}|${specFile}|${fullTitle}`;
}

/** Bundle entries -> ledger additions (e2e source; status decides caliber). */
export function e2eLedgerAdditions(entries) {
  return entries.map(({ record }) => ({
    source: 'e2e',
    specFile: record.specFile,
    fullTitle: record.fullTitle,
    kind: record.status === 'flaky' ? 'flaky' : 'failure',
  }));
}

/** Unit failures -> ledger additions (always the failure caliber). */
export function unitLedgerAdditions(unitFailures) {
  return unitFailures.map((unit) => ({
    source: unit.source,
    specFile: unit.specFile,
    fullTitle: unit.fullTitle,
    kind: 'failure',
  }));
}

function isLedgerRow(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.key === 'string' &&
    typeof value.source === 'string' &&
    typeof value.kind === 'string' &&
    typeof value.specFile === 'string' &&
    typeof value.fullTitle === 'string' &&
    typeof value.firstSeen === 'string' &&
    typeof value.lastSeen === 'string' &&
    typeof value.count === 'number'
  );
}

/**
 * Parse the machine-readable ledger state embedded in the issue body. The
 * state comment is anchored at the END of the body: test titles are
 * uncontrolled input and may themselves contain `-->`, so the terminator
 * is only trusted as the body's final characters, never found by scanning
 * forward. A body that carries the state prefix but does not parse is
 * corrupt — throw, so the caller fails loudly and leaves the issue
 * untouched instead of silently rewriting the ledger from empty.
 */
export function parseLedgerState(body) {
  if (!body || !body.includes(LEDGER_MARKER)) {
    return [];
  }
  const start = body.lastIndexOf(LEDGER_STATE_PREFIX);
  if (start === -1) {
    return [];
  }
  const trimmed = body.replace(/\s+$/, '');
  if (!trimmed.endsWith(' -->')) {
    throw new Error('ledger state comment is not at the end of the issue body');
  }
  const jsonText = trimmed.slice(start + LEDGER_STATE_PREFIX.length, trimmed.length - 4);
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('ledger state JSON is corrupt');
  }
  if (!Array.isArray(parsed)) {
    throw new Error('ledger state JSON is not an array');
  }
  parsed.forEach((row, index) => {
    if (!isLedgerRow(row)) {
      throw new Error(`ledger state row ${index} is malformed: ${JSON.stringify(row)}`);
    }
  });
  return parsed;
}

function dayDiff(fromDate, toDate) {
  return Math.round((Date.parse(toDate) - Date.parse(fromDate)) / 86_400_000);
}

function isSilenced(row, today) {
  return dayDiff(row.lastSeen, today) > SILENCE_DAYS;
}

function escapeCell(text) {
  return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function kindLabel(row) {
  if (row.source === 'e2e') {
    return row.kind === 'flaky' ? 'e2e · flaky' : 'e2e · 失败';
  }
  return `${row.source} · 失败`;
}

function renderLedgerTable(rows) {
  const lines = [
    '| 条目 | 类型 | 首现 | 最近 | 累计 | 最近 run |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    const runCell = row.lastRunUrl ? `[run](${row.lastRunUrl})` : '-';
    lines.push(
      `| \`${escapeCell(row.specFile)}\` — ${escapeCell(row.fullTitle)} | ${kindLabel(row)} | ${row.firstSeen} | ${row.lastSeen} | ${row.count} | ${runCell} |`,
    );
  }
  return lines;
}

/**
 * Render the ledger issue body from rows. The visible tables are derived
 * from the rows; the rows themselves are embedded as JSON in a trailing
 * HTML comment, which is the state the next run increments (the counts in
 * the issue body are the ledger's source of truth).
 */
export function renderLedgerBody(rows, today) {
  const active = rows
    .filter((row) => !isSilenced(row, today))
    .sort(
      (a, b) =>
        b.count - a.count || b.lastSeen.localeCompare(a.lastSeen) || a.key.localeCompare(b.key),
    );
  const silenced = rows
    .filter((row) => isSilenced(row, today))
    .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen) || a.key.localeCompare(b.key));
  const parts = [
    LEDGER_MARKER,
    '# 📒 Flake 台账（自动记账）',
    '',
    '本 issue 由 CI 在每次 main push 后自动更新（`scripts/e2e-failure-digest.mjs --ledger`）。只记账：不自动开/关其他 issue、不 @ 任何人；认领与修复走人工。',
    '',
    '口径：e2e flaky = 重试后通过；失败 = 最终失败；单测无重试、只记失败。三者分行计数、不混算。连续 14 天未再出现的条目自动移入「已静默」；再次出现自动回归活跃并继续累计。',
    '',
    '## 活跃条目',
    '',
  ];
  if (active.length > 0) {
    parts.push(...renderLedgerTable(active));
  } else {
    parts.push('（暂无）');
  }
  parts.push('', '## 已静默（连续 14 天未再出现）', '');
  if (silenced.length > 0) {
    parts.push(...renderLedgerTable(silenced));
  } else {
    parts.push('（暂无）');
  }
  const canonical = rows.toSorted((a, b) => a.key.localeCompare(b.key));
  parts.push('', `${LEDGER_STATE_PREFIX}${JSON.stringify(canonical)} -->`);
  return parts.join('\n');
}

/**
 * One ledger update. Pure: (existing body, this run's additions, today,
 * run identity) -> { body, changed, rows } — or null when there is no
 * ledger issue yet and nothing to record (an all-green push must not
 * create an empty ledger). Idempotent per run: an addition whose key was
 * already counted for runId changes nothing, so re-running the same input
 * produces the same body.
 */
export function updateLedger({ existingBody, additions, today, runId, runUrl }) {
  if (!runId || !runUrl) {
    throw new Error('[failure-digest] the ledger needs a run id and run url');
  }
  const hasIssue = typeof existingBody === 'string' && existingBody.includes(LEDGER_MARKER);
  if (!hasIssue && additions.length === 0) {
    return null;
  }
  const rows = hasIssue ? parseLedgerState(existingBody) : [];
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const seenThisRun = new Set();
  for (const addition of additions) {
    const key = ledgerKey(addition);
    if (seenThisRun.has(key)) {
      continue;
    }
    seenThisRun.add(key);
    const row = byKey.get(key);
    if (row) {
      if (row.lastRunId === runId) {
        continue;
      }
      row.count += 1;
      row.lastSeen = today;
      row.lastRunId = runId;
      row.lastRunUrl = runUrl;
    } else {
      const created = {
        key,
        source: addition.source,
        kind: addition.kind,
        specFile: addition.specFile,
        fullTitle: addition.fullTitle,
        firstSeen: today,
        lastSeen: today,
        count: 1,
        lastRunId: runId,
        lastRunUrl: runUrl,
      };
      byKey.set(key, created);
      rows.push(created);
    }
  }
  const active = rows.filter((row) => !isSilenced(row, today));
  const silenced = rows
    .filter((row) => isSilenced(row, today))
    .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen) || a.key.localeCompare(b.key))
    .slice(0, MAX_SILENCED_ROWS);
  const kept = [...active, ...silenced];
  const body = renderLedgerBody(kept, today);
  return { body, changed: body !== existingBody, rows: kept };
}

/**
 * Find the ledger issue in a list of issues (pull requests excluded). When
 * more than one matches — a listing that once missed the ledger made a run
 * create a second one — the lowest-numbered issue is the ledger, so history
 * keeps accumulating in one place; open duplicates are reported for manual
 * closure instead of silently becoming the live ledger.
 */
export function findLedgerIssue(issues, warn = (message) => console.warn(message)) {
  const matches = issues
    .filter(
      (issue) =>
        !issue.pull_request &&
        issue.title === LEDGER_TITLE &&
        typeof issue.body === 'string' &&
        issue.body.includes(LEDGER_MARKER),
    )
    .sort((a, b) => a.number - b.number);
  const [ledger, ...rest] = matches;
  const duplicates = rest.filter((issue) => issue.state === 'open');
  if (duplicates.length > 0) {
    warn(
      `Ledger: ${duplicates.length} duplicate ledger issue(s) found (${duplicates
        .map((issue) => `#${issue.number}`)
        .join(', ')}); using #${ledger.number}. Close the duplicates manually.`,
    );
  }
  return ledger ?? null;
}

const CLI_OPTIONS = {
  bundles: { type: 'string' },
  'test-results': { type: 'string' },
  'e2e-result': { type: 'string' },
  'run-url': { type: 'string' },
  'run-attempt': { type: 'string' },
  'run-id': { type: 'string' },
  pr: { type: 'string' },
  repo: { type: 'string' },
  date: { type: 'string' },
  ledger: { type: 'boolean' },
};
const REQUIRED_OPTIONS = ['bundles', 'test-results', 'e2e-result', 'run-url', 'run-attempt'];

/** Parse and check the CLI arguments; a missing required option throws. */
export function parseCliArgs(argv) {
  const { values } = parseArgs({ args: argv, options: CLI_OPTIONS, strict: true });
  const missing = REQUIRED_OPTIONS.filter((name) => !values[name]);
  if (values.ledger && !values['run-id']) {
    missing.push('run-id');
  }
  if (values.pr && !values.repo) {
    missing.push('repo');
  }
  if (missing.length > 0) {
    throw new Error(`[failure-digest] missing --${missing.join(', --')}`);
  }
  const runAttempt = Number(values['run-attempt']);
  if (!Number.isInteger(runAttempt) || runAttempt < 1) {
    throw new Error(
      `[failure-digest] --run-attempt is not a positive integer: ${values['run-attempt']}`,
    );
  }
  return { ...values, runAttempt };
}

async function githubRequest(token, repo, method, apiPath, body) {
  const response = await fetch(`https://api.github.com/repos/${repo}${apiPath}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'x-github-api-version': '2022-11-28',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    throw new Error(
      `GitHub API ${method} ${apiPath} -> ${response.status}: ${await response.text()}`,
    );
  }
  return response.status === 204 ? null : response.json();
}

/** Should the digest be posted as a NEW comment? Failures always post; a
 * green result only updates an existing comment (never creates one — a PR
 * that was never red must not gain a bot comment). */
export function shouldPostNewComment({ entries, runFailures, e2eResult, unitFailures = [], jobs }) {
  return (
    (jobs && Object.values(jobs).some((job) => job.result !== 'success')) ||
    entries.length > 0 ||
    runFailures.length > 0 ||
    unitFailures.length > 0 ||
    e2eResult !== 'success'
  );
}

async function runLedger({ args, entries, unitFailures }) {
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  if (!token || !args.repo) {
    throw new Error('[failure-digest] GH_TOKEN and --repo are required with --ledger');
  }
  const issues = [];
  for (let page = 1; page <= 5; page += 1) {
    const batch = await githubRequest(
      token,
      args.repo,
      'GET',
      `/issues?state=all&per_page=100&page=${page}`,
    );
    issues.push(...batch);
    if (batch.length < 100) {
      break;
    }
  }
  const issue = findLedgerIssue(issues);
  const additions = [...e2eLedgerAdditions(entries), ...unitLedgerAdditions(unitFailures)];
  const result = updateLedger({
    existingBody: issue ? issue.body : undefined,
    additions,
    today: args.date ?? new Date().toISOString().slice(0, 10),
    runId: args['run-id'],
    runUrl: args['run-url'],
  });
  if (!result) {
    console.log('Ledger: no issue yet and no failures to record; skipping.');
    return;
  }
  if (!issue) {
    const created = await githubRequest(token, args.repo, 'POST', '/issues', {
      title: LEDGER_TITLE,
      body: result.body,
    });
    console.log(`Ledger: created issue ${created.number} (${result.rows.length} rows)`);
  } else if (result.changed) {
    await githubRequest(token, args.repo, 'PATCH', `/issues/${issue.number}`, {
      body: result.body,
    });
    console.log(`Ledger: updated issue ${issue.number} (${result.rows.length} rows)`);
  } else {
    console.log(`Ledger: issue ${issue.number} unchanged.`);
  }
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const jobs = process.env.CI_TEST_JOBS && JSON.parse(process.env.CI_TEST_JOBS);
  const e2eResult = args['e2e-result'];
  const { entries, runFailures, unitFailures } = await readEvidence({
    bundles: args.bundles,
    testResults: args['test-results'],
    e2eResult,
  });
  const body = renderDigest({
    jobs,
    head: process.env.CI_HEAD_SHA,
    entries,
    runFailures,
    e2eResult,
    runUrl: args['run-url'],
    runAttempt: args.runAttempt,
    unitFailures,
  });
  // The same digest always lands in the job step summary when available —
  // on push-to-main runs this is the only surface (there is no PR).
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `${body}\n`, 'utf8');
  }
  const counts = `${entries.length} bundle records, ${runFailures.length} shards failed outside any test, ${unitFailures.length} unit failures, e2e ${e2eResult}, run attempt ${args.runAttempt}`;
  if (!args.pr) {
    console.log(`Summary-only digest (${counts})`);
    if (args.ledger) {
      await runLedger({ args, entries, unitFailures });
    }
    return;
  }
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  if (!token) {
    throw new Error('[failure-digest] GH_TOKEN is required when --pr is given');
  }
  const comments = [];
  for (let page = 1; page <= 5; page += 1) {
    const batch = await githubRequest(
      token,
      args.repo,
      'GET',
      `/issues/${args.pr}/comments?per_page=100&page=${page}`,
    );
    comments.push(...batch);
    if (batch.length < 100) {
      break;
    }
  }
  const existingId = findDigestComment(comments);
  if (existingId !== null) {
    await githubRequest(token, args.repo, 'PATCH', `/issues/comments/${existingId}`, { body });
    console.log(`Updated digest comment ${existingId} (${counts})`);
  } else if (shouldPostNewComment({ entries, runFailures, e2eResult, unitFailures, jobs })) {
    const created = await githubRequest(token, args.repo, 'POST', `/issues/${args.pr}/comments`, {
      body,
    });
    console.log(`Created digest comment ${created.id} (${counts})`);
  } else {
    console.log('E2E green and no prior digest comment; not posting (no comment spam).');
  }
}

const invokedDirectly =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
