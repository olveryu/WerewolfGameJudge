import { createHash } from 'node:crypto';

export const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function check(condition, message) {
  if (!condition) throw new Error(message);
}

function number(value) {
  check(Number.isSafeInteger(value) && value >= 0, 'Expected nonnegative integer');
  return value;
}

function choice(value, options) {
  check(options.includes(value), `Expected one of ${options.join(', ')}`);
  return value;
}

function identity(value) {
  check(
    typeof value === 'string' && value.length > 0 && value.length <= 256,
    'Missing or invalid source ID',
  );
  return digest(value);
}

function revision(value) {
  check(typeof value === 'string' && /^[a-f0-9]{40}$/.test(value), 'Expected full Git SHA');
  return value;
}

const states = ['start', 'pause', 'interrupt', 'resume', 'success', 'failure', 'cancel'];
const terminal = new Set(['success', 'failure', 'cancel']);
const counters = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'];
const conclusions = ['success', 'failure', 'cancelled', 'skipped', 'timed_out', 'unknown'];

/** Project live Copilot SDK events immediately. Never serialize an SDK envelope. */
export function copilot({ type, timestamp, id, data }) {
  const at = Date.parse(timestamp);
  if (type === 'assistant.usage') {
    const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens } = data;
    return {
      kind: 'usage',
      at,
      id: data.apiCallId ?? id,
      durationMs: data.duration,
      inputTokens,
      outputTokens,
      cacheReadTokens: data.cacheDetailsReported === false ? null : cacheReadTokens,
      cacheWriteTokens: data.cacheDetailsReported === false ? null : cacheWriteTokens,
    };
  }
  if (type === 'tool.execution_start') return { kind: 'begin', at, id: data.toolCallId };
  if (type === 'tool.execution_complete') {
    check(typeof data.success === 'boolean', 'Expected SDK tool outcome');
    return { kind: 'end', at, id: data.toolCallId, failed: !data.success };
  }
  check(
    ['session.idle', 'session.shutdown', 'assistant.turn_end'].includes(type),
    'Unsupported SDK event',
  );
  return { kind: 'boundary', at, id };
}

/** Only return fixed fields, enumerations, numbers, revisions and opaque hashes. */
export function project(source) {
  const { kind, at } = source;
  check(number(at) > 0 && at <= 8640000000000000, 'Invalid event timestamp');
  if (states.includes(kind)) return { kind, at, sha: revision(source.sha) };
  if (kind === 'ci') {
    const { run, attempt, job, draft, gate, conclusion, head, checkout } = source;
    const queuedAt = source.queuedAt == null ? null : number(source.queuedAt);
    const startedAt = source.startedAt == null ? null : number(source.startedAt);
    check(
      (startedAt === null || (startedAt > 0 && startedAt <= at)) &&
        (queuedAt === null || (queuedAt > 0 && queuedAt <= (startedAt ?? at))),
      'Invalid CI job timeline',
    );
    check(number(run) && number(attempt) && number(job), 'Expected positive CI IDs');
    check(
      typeof gate === 'boolean' && [true, false, null].includes(draft),
      'Expected gate and draft flags',
    );
    return {
      kind,
      at,
      run,
      attempt,
      job,
      queuedAt,
      startedAt,
      draft,
      gate,
      conclusion: choice(conclusion, conclusions),
      head: revision(head),
      checkout: checkout == null ? null : revision(checkout),
    };
  }
  const event = { kind, at, id: identity(source.id) };
  switch (kind) {
    case 'usage':
      event.durationMs = source.durationMs == null ? null : number(source.durationMs);
      for (const key of counters) event[key] = source[key] == null ? null : number(source[key]);
      break;
    case 'end':
      check(typeof source.failed === 'boolean', 'Expected failed flag');
      event.failed = source.failed;
      break;
    case 'friction':
      event.reason = choice(source.reason, ['retry', 'routing', 'approval', 'selection']);
      break;
    case 'begin':
    case 'boundary':
    case 'wait':
    case 'continue':
      break;
    default:
      throw new Error('Unknown event kind');
  }
  return event;
}

export function eventKey(event) {
  if (event.kind === 'ci') return `ci:${event.run}:${event.attempt}:${event.job}`;
  if (states.includes(event.kind)) return `state:${event.at}`;
  return `${event.kind}:${event.id}`;
}

function classify(event) {
  if (event.conclusion === 'timed_out') return 'failure';
  if (event.conclusion !== 'failure' || !event.gate) return event.conclusion;
  if (event.draft === null) return 'unknown';
  return event.draft ? 'draft-block' : 'gate-block';
}

function union(intervals) {
  let total = 0;
  let cursor = 0;
  for (const [start, end] of intervals.sort(([a], [b]) => a - b)) {
    total += Math.max(0, end - Math.max(start, cursor));
    cursor = Math.max(cursor, end);
  }
  return total;
}

function durations(events) {
  const active = [];
  const waiting = [];
  const pending = new Map();
  for (const event of [...events].sort(
    (a, b) =>
      a.at - b.at ||
      Number(['end', 'continue'].includes(a.kind)) - Number(['end', 'continue'].includes(b.kind)),
  )) {
    if (event.kind === 'begin' || event.kind === 'wait') {
      pending.set(`${event.kind}:${event.id}`, event.at);
    } else if (event.kind === 'end' || event.kind === 'continue') {
      const tool = event.kind === 'end';
      const key = `${tool ? 'begin' : 'wait'}:${event.id}`;
      if (!pending.has(key)) return null;
      (tool ? active : waiting).push([pending.get(key), event.at]);
      pending.delete(key);
    }
  }
  if (pending.size) return null;
  const toolMs = union(active);
  const observedMs = union([...active, ...waiting]);
  return { toolMs, observedMs, waitOnlyMs: observedMs - toolMs, waitMs: union(waiting) };
}

function total(rows, key) {
  if (!rows.length || rows.some((row) => row[key] == null)) return null;
  return rows.reduce((sum, row) => number(sum + row[key]), 0);
}

/** Sum task costs, not elapsed time across concurrent tasks. */
export function totals(tasks) {
  return {
    wallMs: total(tasks, 'wallMs'),
    modelMs: total(tasks, 'modelMs'),
    requests: total(tasks, 'requests'),
    tokens: Object.fromEntries(
      counters.map((key) => [
        key,
        total(
          tasks.map((task) => task.tokens),
          key,
        ),
      ]),
    ),
  };
}

/** Replay event time, not arrival order. Missing lifecycle edges invalidate completion. */
export function recap(events) {
  const lifecycle = events.filter(({ kind }) => states.includes(kind));
  if (
    lifecycle.slice(1).some(({ kind }) => kind === 'start') ||
    lifecycle.slice(0, -1).some(({ kind }) => terminal.has(kind))
  )
    return { state: 'conflict' };
  if (lifecycle[0]?.kind !== 'start') return { state: 'incomplete' };
  let state = 'running';
  let pausedMs = 0;
  let previous = lifecycle[0];
  for (const event of lifecycle.slice(1)) {
    const { kind } = event;
    if (state !== 'running') {
      if (kind !== 'resume' && kind !== 'cancel') return { state: 'incomplete' };
      pausedMs += event.at - previous.at;
    } else if (kind === 'resume') return { state: 'incomplete' };
    state = kind === 'resume' ? 'running' : kind;
    previous = event;
  }
  if (!terminal.has(state)) return { state };
  const start = lifecycle[0];
  if (events[0].at < start.at || events.at(-1).at > previous.at) return { state: 'conflict' };
  const usage = events.filter(({ kind }) => kind === 'usage');
  const tokens = {};
  for (const key of counters) {
    tokens[key] = total(usage, key);
  }
  const jobs = [];
  const friction = {};
  function count(reason) {
    friction[reason] = (friction[reason] ?? 0) + 1;
  }
  for (const event of events) {
    if (event.kind === 'ci') {
      const result = classify(event);
      const { queuedAt, startedAt, at } = event;
      const queueMs = queuedAt == null || startedAt == null ? null : startedAt - queuedAt;
      const executionMs = startedAt == null ? null : at - startedAt;
      jobs.push({ ...event, result, queueMs, executionMs });
      if (result === 'failure') count('ci');
    }
    if (event.failed) count('tool');
    if (event.reason) count(event.reason);
    if (event.kind === 'interrupt') count('interrupt');
  }
  return {
    state,
    start: start.sha,
    head: previous.sha,
    ended: previous.at,
    wallMs: previous.at - start.at,
    pausedMs,
    durations: durations(events),
    requests: usage.length,
    modelMs: total(usage, 'durationMs'),
    tokens,
    jobs,
    friction,
  };
}
