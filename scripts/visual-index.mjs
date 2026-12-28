import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

import { evidenceState, readEvidencePair } from './visual-evidence.mjs';

const positive = z.int().positive();
const gitId = z.string().regex(/^[0-9a-f]{40}$/);
const digest = z.hash('sha256');
const filename = z.string().regex(/^[a-zA-Z0-9_-]+\.png$/);
const source = z.strictObject({
  run: positive,
  base: gitId,
  head: gitId,
  checkout: gitId,
  inputDigest: digest,
  environmentDigest: digest,
});
const producer = z.strictObject({
  shard: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  attempt: positive,
  sourceDigest: digest,
});
const file = z.strictObject({
  name: filename,
  baselineBlob: gitId.nullable(),
  state: evidenceState.nullable(),
});
const plan = producer.extend({ files: z.array(file).min(1) });
const receipt = producer.extend({
  source,
  files: z
    .array(
      z.strictObject({ name: filename, candidateDigest: digest, state: evidenceState.nullable() }),
    )
    .min(1),
});
const result = z.strictObject({
  name: filename,
  baselineBlob: gitId.nullable(),
  candidateDigest: digest,
  outcome: z.enum(['match', 'difference', 'new']),
});
const comparison = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('not-run') }),
  z.strictObject({ status: z.literal('failed'), source, attempt: positive }),
  z.strictObject({
    status: z.literal('complete'),
    source,
    attempt: positive,
    results: z.array(result).min(1),
  }),
]);
const timestamp = z.iso.datetime({ precision: 0 });
const artifact = z
  .strictObject({ source, attempt: positive, digest, expiresAt: timestamp })
  .nullable();
const input = z.strictObject({
  version: z.literal(1),
  purpose: z.literal('regression'),
  source,
  attempt: positive,
  shards: z.array(plan).min(1),
  receipts: z.array(receipt),
  comparison,
  observedAt: timestamp,
  candidates: artifact,
  differences: artifact,
});

function unique(entries, key) {
  const map = new Map();
  for (const entry of entries) {
    const id = entry[key];
    if (map.has(id)) throw new Error(`[visual-index] duplicate ${key}: ${id}`);
    map.set(id, entry);
  }
  return map;
}

function verifyReceipts({ shards, receipts, source, attempt }) {
  const plans = unique(shards, 'shard');
  const received = unique(receipts, 'shard');
  const candidates = unique(
    receipts.flatMap((part) => part.files),
    'name',
  );
  unique(
    shards.flatMap((part) => part.files),
    'name',
  );
  for (const part of shards) {
    if (part.attempt > attempt) throw new Error(`[visual-index] future attempt: ${part.shard}`);
  }
  for (const { files, source: actual, ...origin } of received.values()) {
    const expected = plans.get(origin.shard);
    if (!expected) throw new Error(`[visual-index] unexpected shard: ${origin.shard}`);
    const { files: planned, ...producer } = expected;
    if (!isDeepStrictEqual(source, actual) || !isDeepStrictEqual(origin, producer))
      throw new Error(`[visual-index] producer mismatch: ${origin.shard}`);
    const names = unique(planned, 'name');
    if (
      files.length !== names.size ||
      files.some(({ name, state }) => !isDeepStrictEqual(names.get(name)?.state, state))
    )
      throw new Error(`[visual-index] file inventory mismatch: ${origin.shard}`);
  }
  return {
    candidates,
    missing: [...plans.keys()].filter((id) => !received.has(id)),
  };
}

/** Join validated declarations. Completeness and provenance are not approval. */
export function buildVisualIndex(raw) {
  const data = input.parse(raw);
  const { comparison, source, attempt, observedAt } = data;
  const { candidates, missing } = verifyReceipts(data);
  if (comparison.status !== 'not-run') {
    if (
      missing.length ||
      !isDeepStrictEqual(comparison.source, source) ||
      comparison.attempt !== attempt
    )
      throw new Error('[visual-index] incompatible comparison source or incomplete shards');
  }
  const complete = comparison.status === 'complete';
  const results = complete ? unique(comparison.results, 'name') : null;
  if (results && results.size !== candidates.size)
    throw new Error('[visual-index] incomplete comparison inventory');
  const keys = new Set();
  const rows = [];
  const counts = complete ? { match: 0, difference: 0, new: 0 } : null;
  for (const part of data.shards) {
    for (const { name, baselineBlob, state } of part.files) {
      const candidateDigest = candidates.get(name)?.candidateDigest ?? null;
      if (state) {
        const key = JSON.stringify(state);
        if (keys.has(key)) throw new Error(`[visual-index] duplicate business key: ${name}`);
        keys.add(key);
        if (baselineBlob && candidateDigest) {
          readEvidencePair({
            version: data.version,
            purpose: data.purpose,
            left: { state, source: { kind: 'baseline', reference: baselineBlob } },
            right: {
              state: candidates.get(name).state,
              source: { kind: 'candidate', reference: candidateDigest },
            },
          });
        }
      }
      const match = results?.get(name);
      if (results) {
        if (
          !match ||
          match.baselineBlob !== baselineBlob ||
          match.candidateDigest !== candidateDigest ||
          (match.outcome === 'new') !== (baselineBlob === null)
        )
          throw new Error(`[visual-index] comparison mismatch: ${name}`);
        counts[match.outcome]++;
      }
      rows.push({
        shard: part.shard,
        name,
        state,
        baselineBlob,
        candidateDigest,
        outcome: match?.outcome ?? null,
      });
    }
  }
  function availability(record) {
    if (!record) return { status: 'missing' };
    if (missing.length || record.attempt !== attempt || !isDeepStrictEqual(record.source, source))
      throw new Error('[visual-index] incompatible artifact source or incomplete shards');
    const { digest, expiresAt } = record;
    return { digest, expiresAt, status: expiresAt <= observedAt ? 'expired' : 'available' };
  }
  if (data.differences && (!complete || counts.match === rows.length))
    throw new Error('[visual-index] differences without a completed comparison showing drift');
  return {
    version: data.version,
    purpose: data.purpose,
    source,
    attempt,
    observedAt,
    shards: data.shards.map(({ shard, attempt, sourceDigest }) => ({
      shard,
      attempt,
      sourceDigest,
    })),
    missing,
    comparison: comparison.status,
    counts,
    candidates: availability(data.candidates),
    differences: availability(data.differences),
    rows,
  };
}

const outcomes = { match: '匹配', difference: '差异', new: '新增' };
const availabilityLabels = {
  available: '可用',
  missing: '缺失',
  expired: '过期',
  unregistered: '尚未登记',
  unchanged: '无差异，无需生成',
  unevaluated: '未评估',
};

function summary(index) {
  const { counts, missing, rows, coverage } = index;
  const title = coverage
    ? `CI 回归索引 · ${coverage.scope} · 未选 ${coverage.excluded.length} · 缺片 ${missing.length}`
    : '合成回归索引';
  const filename = coverage ? 'visual-index.json' : 'index.json';
  const overview = counts
    ? `差异 ${counts.difference} · 新增 ${counts.new} · 匹配 ${counts.match}`
    : `${index.comparison === 'failed' ? '比较器失败' : '未执行比较'} · 结果未评估`;
  const lines = [
    `# ${title} · 仓库金图与候选（非版本实拍或批准）`,
    '',
    `计划 ${rows.length} 项 · ${overview}`,
    '',
    `缺片：${missing.length ? missing.map((id) => `\`${id}\``).join('、') : '无'}`,
    '',
    `候选包：${availabilityLabels[index.candidates.status]} · 差异包：${availabilityLabels[index.differences.status]}`,
    '',
    `文字、语义、裁外未评估。完整业务键及来源见 [${filename}](./${filename})。`,
    '',
  ];
  const attempts = new Map(index.shards.map(({ shard, attempt }) => [shard, attempt]));
  function table(entries) {
    lines.push('|结果|业务检查点|文件|生产片 / attempt|', '|---|---|---|---|');
    for (const { shard, state, name, outcome, candidateDigest } of entries) {
      const point = state
        ? `\`${state.group}/${state.scene}/${state.checkpoint}/${state.actor}\``
        : '缺业务键';
      const status = outcome ? outcomes[outcome] : candidateDigest ? '未评估' : '缺片';
      lines.push(
        `|${status}|${point}|\`${name}\`|\`${shard}\` / ${candidateDigest ? attempts.get(shard) : '未收到'}|`,
      );
    }
    lines.push('');
  }
  const gaps = rows.filter((row) => !row.state);
  if (gaps.length) lines.push(`缺业务键 ${gaps.length} 项（仅文件记录，不据此推断新增）。`, '');
  const matches = rows.filter((row) => row.outcome === 'match');
  const priority = rows.filter((row) => row.outcome !== 'match');
  if (priority.length) table(priority);
  if (matches.length) {
    lines.push(`<details><summary>匹配（${matches.length}）</summary>`, '');
    table(matches);
    lines.push('</details>', '');
  }
  return lines.join('\n');
}

/** Serialize both views from one validated result, never truncate either. */
export function renderVisualIndex(raw, coverage) {
  const index = buildVisualIndex(raw);
  if (coverage) {
    index.coverage = coverage;
    // CI builds the index before the separate diff artifact is published.
    if (!raw.differences) {
      if (!index.counts) index.differences.status = 'unevaluated';
      else
        index.differences.status =
          index.counts.difference || index.counts.new ? 'unregistered' : 'unchanged';
    }
  }
  const json = JSON.stringify(index) + '\n';
  const markdown = summary(index);
  if (Buffer.byteLength(json) + Buffer.byteLength(markdown) > 1024 * 1024)
    throw new Error('[visual-index] combined output exceeds 1 MiB');
  return { json, markdown };
}

if (import.meta.main) {
  const [path, directory, ...extra] = process.argv.slice(2);
  if (!directory || extra.length)
    throw new Error('Usage: node scripts/visual-index.mjs INPUT.json NEW_DIRECTORY');
  const output = resolve(directory);
  const parent = relative(process.cwd(), realpathSync(dirname(output)));
  if (parent !== '..' && !parent.startsWith('../'))
    throw new Error('[visual-index] choose a new directory outside the repository');
  const { json, markdown } = renderVisualIndex(JSON.parse(readFileSync(path, 'utf8')));
  mkdirSync(output, { mode: 0o700 });
  try {
    writeFileSync(join(output, 'index.json'), json, { flag: 'wx' });
    writeFileSync(join(output, 'summary.md'), markdown, { flag: 'wx' });
  } catch (error) {
    rmSync(output, { recursive: true, force: true });
    throw error;
  }
}
