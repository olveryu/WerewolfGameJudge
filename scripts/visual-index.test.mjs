import { expect, test } from 'vitest';
import { buildVisualIndex, renderVisualIndex } from './visual-index.mjs';
import { renderCIReview } from './visual-review.mjs';

function example() {
  const source = {
    run: 420,
    base: '1'.repeat(40),
    head: '2'.repeat(40),
    checkout: '3'.repeat(40),
    inputDigest: '4'.repeat(64),
    environmentDigest: '5'.repeat(64),
  };
  const state = {
    provider: 'preview',
    group: 'demo',
    scene: 'lobby',
    recipe: 'room',
    recipeVersion: 1,
    checkpoint: 'ready',
    actor: 'host',
    seat: 0,
    targetSeat: null,
    project: 'visual-390',
    width: 390,
    height: 844,
    textPercent: 100,
  };
  const rows = [
    {
      name: 'host.png',
      baselineBlob: 'a'.repeat(40),
      candidateDigest: 'b'.repeat(64),
      state,
      outcome: 'match',
    },
    {
      name: 'guest.png',
      baselineBlob: 'c'.repeat(40),
      candidateDigest: 'd'.repeat(64),
      state: { ...state, actor: 'guest', seat: 1 },
      outcome: 'difference',
    },
    {
      name: 'extra.png',
      baselineBlob: null,
      candidateDigest: 'e'.repeat(64),
      state: null,
      outcome: 'new',
    },
  ];
  const producers = [2, 3].map((attempt, i) => ({
    shard: `visual-390-${i + 1}`,
    attempt,
    sourceDigest: String(i + 6).repeat(64),
    files: i ? rows.slice(1) : rows.slice(0, 1),
  }));
  const observedAt = '2026-12-20T00:00:00Z';
  const data = {
    version: 1,
    purpose: 'regression',
    source,
    attempt: 3,
    observedAt,
    candidates: { source, attempt: 3, digest: '8'.repeat(64), expiresAt: observedAt },
    differences: { source, attempt: 3, digest: '9'.repeat(64), expiresAt: '2027-01-01T00:00:00Z' },
    shards: producers.map(({ files, ...part }) => ({
      ...part,
      files: files.map(({ name, baselineBlob, state }) => ({ name, baselineBlob, state })),
    })),
    receipts: producers.map(({ files, ...part }) => ({
      ...part,
      source,
      files: files.map(({ name, candidateDigest, state }) => ({ name, candidateDigest, state })),
    })),
    comparison: {
      status: 'complete',
      source,
      attempt: 3,
      results: rows.map(({ name, baselineBlob, candidateDigest, outcome }) => ({
        name,
        baselineBlob,
        candidateDigest,
        outcome,
      })),
    },
  };
  return JSON.parse(JSON.stringify(data));
}

test('keeps comparator outcomes after expiry and folds only matches after review priorities', () => {
  const { json, markdown } = renderVisualIndex(example());
  const index = JSON.parse(json);
  expect(index.counts).toEqual({ match: 1, difference: 1, new: 1 });
  expect(index.shards.map((part) => part.attempt)).toEqual([2, 3]);
  expect(index.candidates.status).toBe('expired');
  expect(index.differences.status).toBe('available');
  const [visible, folded] = markdown.split('<details>');
  expect(visible).toContain('|差异|');
  expect(visible).toContain('|新增|缺业务键|');
  expect(visible).not.toContain('host.png');
  expect(folded).toContain('|匹配|');
  expect(folded).not.toContain('guest.png');
  expect(markdown + json).not.toContain('data:image');
});

const coverage = {
  scope: 'targeted',
  excluded: ['outside.png'],
  images: Object.fromEntries(
    ['host.png', 'guest.png', 'extra.png'].map((name) => [
      name,
      { file: 'e2e/visual/rooms.spec.ts', project: 'visual-390', owner: 'avalon' },
    ]),
  ),
};

test('CI keeps matches in the index but never loads them into a mixed review', () => {
  const data = example();
  data.differences = null;
  const { json, markdown } = renderVisualIndex(data, coverage);
  const index = JSON.parse(json);
  expect(index.rows).toHaveLength(3);
  expect(markdown).toContain('host.png');
  expect(markdown).toContain('未选 1 · 缺片 0');
  expect(markdown).toContain('差异包：尚未登记');
  const loaded = [];
  const html = renderCIReview(index, (name, kind) => {
    loaded.push(`${name}:${kind}`);
    return Buffer.from('image');
  });
  expect(loaded.sort()).toEqual([
    'extra.png:candidate',
    'guest.png:baseline',
    'guest.png:candidate',
    'guest.png:diff',
  ]);
  expect(html).not.toContain('host.png');
  expect(html).toContain('id="filters"');
  expect(html).toContain('查看差异图');
  expect(html).toContain('新增，无原图');
});

test('unmapped matches are neither new nor silently mapped, even with no drift', () => {
  const data = example();
  data.differences = null;
  data.shards[1].files[1].baselineBlob = 'f'.repeat(40);
  data.comparison.results[2].baselineBlob = 'f'.repeat(40);
  for (const row of data.comparison.results) row.outcome = 'match';
  const { json, markdown } = renderVisualIndex(data);
  expect(JSON.parse(json).rows[2]).toMatchObject({ state: null, outcome: 'match' });
  expect(markdown).toContain('差异 0 · 新增 0 · 匹配 3');
  expect(markdown).toContain('缺业务键 1 项');
  const ci = renderVisualIndex(data, coverage);
  expect(ci.markdown).toContain('差异包：无差异，无需生成');
  const html = renderCIReview(JSON.parse(ci.json), () => {
    throw new Error('Unexpected image read');
  });
  expect(html).toContain('本次比较范围内无差异');
  expect(html).toContain('匹配 3');
  expect(html).not.toMatch(/<script|<img|<select|data:image/);
});

test('missing shards and failed comparisons are different gaps, neither is a clean comparison', () => {
  const data = example();
  data.differences = null;
  delete data.comparison.results;
  data.comparison.status = 'failed';
  const failed = renderVisualIndex(data);
  expect(failed.markdown).toContain('比较器失败 · 结果未评估');
  expect(JSON.parse(failed.json).counts).toBeNull();
  data.receipts.pop();
  data.candidates = null;
  expect(() => buildVisualIndex(data)).toThrow(/incomplete shards/);
  data.comparison = { status: 'not-run' };
  const partial = renderVisualIndex(data);
  expect(partial.markdown).toContain('缺片：`visual-390-2`');
  expect(partial.markdown).not.toContain('差异 0');
  expect(JSON.parse(partial.json).rows[1]).toMatchObject({ candidateDigest: null, outcome: null });
  const ci = renderVisualIndex(data, coverage);
  expect(ci.markdown).toContain('未选 1 · 缺片 1');
  expect(ci.markdown).toContain('候选包：缺失 · 差异包：未评估');
  expect(() => renderCIReview(JSON.parse(ci.json))).toThrow(/incomplete/);
});

test('rejects stale producers, ambiguous inventories, mixed comparisons and unsolicited inputs', () => {
  const duplicate = example();
  duplicate.shards[1].files[0].state = duplicate.shards[0].files[0].state;
  duplicate.receipts[1].files[0].state = duplicate.receipts[0].files[0].state;
  expect(() => renderVisualIndex(duplicate)).toThrow(/duplicate business key: guest.png/);
  for (const change of [
    (d) => (d.purpose = 'revision'),
    (d) => (d.receipts[0].source.checkout = d.source.head),
    (d) => (d.receipts[0].source.base = d.source.head),
    (d) => (d.receipts[0].source.head = d.source.base),
    (d) => d.receipts[0].source.run++,
    (d) => (d.receipts[0].source.inputDigest = d.source.environmentDigest),
    (d) => (d.receipts[0].source.environmentDigest = d.source.inputDigest),
    (d) => d.receipts[0].attempt++,
    (d) => (d.receipts[0].sourceDigest = d.shards[1].sourceDigest),
    (d) => d.receipts[0].files[0].state.seat++,
    (d) => d.receipts.push(d.receipts[0]),
    (d) => d.shards.push(d.shards[0]),
    (d) => d.receipts[1].files.pop(),
    (d) => (d.receipts[1].files[0].name = 'host.png'),
    (d) => d.comparison.source.run++,
    (d) => d.comparison.attempt--,
    (d) => (d.comparison.results[0].baselineBlob = d.source.base),
    (d) => (d.comparison.results[0].candidateDigest = d.source.inputDigest),
    (d) => (d.comparison.results[2].outcome = 'match'),
    (d) => d.comparison.results.pop(),
    (d) => d.comparison.results.push(d.comparison.results[0]),
    (d) => d.candidates.attempt--,
    (d) => (d.differences.source.checkout = d.source.base),
    (d) => (d.receipts[0].files[0].image = 'data:image/png;base64,AAA'),
    (d) => (d.shards[0].files[0].name = '../other.png'),
  ]) {
    const data = example();
    change(data);
    expect(() => renderVisualIndex(data), String(change)).toThrow();
  }
});

test('enforces the combined UTF-8 budget without truncating or dropping matches', () => {
  const data = example();
  const large = 'x'.repeat(540_000);
  data.shards[0].files[0].state.checkpoint = large;
  data.receipts[0].files[0].state.checkpoint = large;
  expect(() => renderVisualIndex(data)).toThrow(/combined output exceeds 1 MiB/);
});
