/**
 * Word category admin operations against the replayed D1 chain: every operation either commits
 * with its audit row or changes nothing, merges leave no reference behind and keep submission
 * content hashes equal to the ingestion definition, and deletes refuse referenced categories.
 */
import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import {
  type GameWordGame,
  type WordCategory,
  type WordCategoryId,
  wordCategoryIdSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { seedWordCategory } from '../../../../test/wordCategories';
import { sha256Hex } from '../../crypto/sha256Hex';
import {
  addFibWordSearch,
  createWordCategory,
  deleteWordCategory,
  listWordCategories,
  listWordCategorySummaries,
  mergeWordCategory,
  movePacksToCategory,
  moveWordsToCategory,
  renameWordCategory,
  reorderWordCategories,
  setWordCategoryAudience,
  WordCategoryInUseError,
  WordCategoryNameTakenError,
  WordCategoryNotFoundError,
  WordCategoryRequestError,
} from '../categories';

const NOW = '2026-12-08T00:00:00.000Z';
/** Well-formed, never a row. */
const MISSING = wordCategoryIdSchema.parse('missingCategory');

beforeEach(async () => {
  await env.DB.batch(
    [
      'DELETE FROM word_submission_events',
      'DELETE FROM word_submission_actions',
      'DELETE FROM word_submission_control_events',
      'DELETE FROM word_submission_credentials',
      'DELETE FROM word_submission_items',
      'DELETE FROM word_submission_batches',
      'DELETE FROM word_submission_daily_usage',
      'DELETE FROM word_submission_agents',
      'DELETE FROM word_category_changes',
      'DELETE FROM drawguess_words',
      'DELETE FROM drawguess_word_packs',
      'DELETE FROM undercover_word_pairs',
      `UPDATE word_submission_limits SET accepting = 1, pending_count = 0,
       awaiting_review_count = 0, awaiting_publication_count = 0, failed_count = 0,
       published_count = 0, submission_day = '', submitted_today = 0 WHERE id = 1`,
    ].map((sql) => env.DB.prepare(sql)),
  );
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO word_submission_agents (id, name, description, games_json, status, daily_quota, pending_quota, created_at)
       VALUES ('agent-1', 'Muse', '', '["drawguess","undercover","fibking","decrypto"]', 'active', 1000, 1000, ?)`,
    ).bind(NOW),
    env.DB.prepare(
      `INSERT INTO word_submission_batches (id, agent_id, game, idempotency_key, request_hash, created_at)
       VALUES ('batch-1', 'agent-1', 'drawguess', 'key-1', 'hash-1', ?)`,
    ).bind(NOW),
  ]);
});

async function insertDrawGuessWord(id: string, category: WordCategoryId): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO drawguess_words (id, word, pinyin_initials, category, difficulty, status, created_at)
     VALUES (?, ?, 'x', ?, 'easy', 'active', ?)`,
  )
    .bind(id, `词${id}`, category, NOW)
    .run();
}

async function insertDrawGuessPack(id: string, category: WordCategoryId): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO drawguess_word_packs (id, category, request_token, status, model, prompt_version, review_version, created_at)
     VALUES (?, ?, ?, 'published', 'model', 'p', 'r', ?)`,
  )
    .bind(id, category, `token-${id}`, NOW)
    .run();
}

async function insertDrawGuessSubmission(
  id: string,
  identity: string,
  category: WordCategoryId,
  status = 'pending',
): Promise<void> {
  const content = { word: `词${identity}`, category, difficulty: 'easy', potentialIssues: [] };
  await env.DB.prepare(
    `INSERT INTO word_submission_items
     (id, batch_id, game, client_item_id, identity, content_hash, title, category, material_json,
      verified_material_json, status)
     VALUES (?, 'batch-1', 'drawguess', ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      `client-${id}`,
      identity,
      await sha256Hex(canonicalJson({ game: 'drawguess', content })),
      content.word,
      category,
      JSON.stringify(content),
      JSON.stringify(content),
      status,
    )
    .run();
}

interface SubmissionRow {
  readonly category: string;
  readonly material: string;
  readonly verified: string;
  readonly hash: string;
  readonly revision: number;
}

async function readSubmission(id: string): Promise<SubmissionRow> {
  const row = await env.DB.prepare(
    `SELECT category, json_extract(material_json, '$.category') AS material,
       json_extract(verified_material_json, '$.category') AS verified,
       content_hash AS hash, revision, material_json AS raw
     FROM word_submission_items WHERE id = ?`,
  )
    .bind(id)
    .first<SubmissionRow & { raw: string }>();
  if (row === null) throw new Error(`submission ${id} missing`);
  const content: unknown = JSON.parse(row.raw);
  expect(row.hash).toBe(await sha256Hex(canonicalJson({ game: 'drawguess', content })));
  return row;
}

async function auditDetails(operation: string): Promise<unknown[]> {
  const { results } = await env.DB.prepare(
    'SELECT detail_json AS detail FROM word_category_changes WHERE operation = ? ORDER BY created_at, rowid',
  )
    .bind(operation)
    .all<{ detail: string }>();
  return results.map((row): unknown => JSON.parse(row.detail));
}

/** Makes UPDATEs of `table` skip the row `id`, standing in for it changing between read and batch. */
async function withUpdateSkipped(
  table: string,
  id: string,
  run: () => Promise<void>,
): Promise<void> {
  await env.DB.prepare(
    `CREATE TRIGGER test_skip_${table} BEFORE UPDATE OF category ON ${table}
     WHEN OLD.id = '${id}' BEGIN SELECT RAISE(IGNORE); END`,
  ).run();
  try {
    await run();
  } finally {
    await env.DB.prepare(`DROP TRIGGER test_skip_${table}`).run();
  }
}

/** A submission row of `game` in `category`; its material is opaque to the category operations. */
async function insertSubmissionOfGame(
  id: string,
  game: GameWordGame,
  identity: string,
  category: WordCategoryId,
  status: string,
): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO word_submission_batches (id, agent_id, game, idempotency_key, request_hash, created_at)
       VALUES (?, 'agent-1', ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
    ).bind(`batch-${game}`, game, `key-${game}`, `hash-${game}`, NOW),
    env.DB.prepare(
      `INSERT INTO word_submission_items
       (id, batch_id, game, client_item_id, identity, content_hash, title, category, material_json, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      `batch-${game}`,
      game,
      `client-${id}`,
      identity,
      `hash-${id}`,
      identity,
      category,
      JSON.stringify({ category }),
      status,
    ),
  ]);
}

/** Runs `run` with a temporary trigger `name` created from `sql`, dropping it afterwards. */
async function withTrigger(name: string, sql: string, run: () => Promise<void>): Promise<void> {
  await env.DB.prepare(sql).run();
  try {
    await run();
  } finally {
    await env.DB.prepare(`DROP TRIGGER ${name}`).run();
  }
}

/** Pack id → category, for the packs of the shared drawguess table. */
async function packCategories(): Promise<Record<string, string>> {
  const { results } = await env.DB.prepare(
    'SELECT id, category FROM drawguess_word_packs ORDER BY id',
  ).all<{ id: string; category: string }>();
  return Object.fromEntries(results.map(({ id, category }) => [id, category]));
}

async function auditOperations(game: GameWordGame): Promise<string[]> {
  const { results } = await env.DB.prepare(
    'SELECT operation FROM word_category_changes WHERE game = ? ORDER BY created_at, rowid',
  )
    .bind(game)
    .all<{ operation: string }>();
  return results.map((row) => row.operation);
}

describe('createWordCategory', () => {
  it('appends a generated id at the end of the order and audits it', async () => {
    const created = await createWordCategory(env.DB, 'drawguess', '后台新建');
    expect(created.id).toMatch(/^c[a-z0-9]{10}$/);
    const categories = await listWordCategories(env.DB, 'drawguess');
    expect(categories.at(-1)).toEqual(created);
    expect(await auditOperations('drawguess')).toEqual(['create']);
  });

  it('refuses a taken name and a blank name without writing', async () => {
    const created = await createWordCategory(env.DB, 'drawguess', '重名');
    await expect(createWordCategory(env.DB, 'drawguess', '重名')).rejects.toBeInstanceOf(
      WordCategoryNameTakenError,
    );
    // The route parses names; the D1 CHECK still refuses a malformed one.
    await expect(createWordCategory(env.DB, 'drawguess', ' 有空格 ')).rejects.toThrow(
      /CHECK constraint failed/,
    );
    // Names are unique per game, so another game may reuse it.
    await expect(createWordCategory(env.DB, 'undercover', '重名')).resolves.toMatchObject({
      name: '重名',
    });
    expect(
      (await listWordCategories(env.DB, 'drawguess')).filter((c) => c.name === '重名'),
    ).toEqual([created]);
  });

  it('answers concurrent creates of one name from the UNIQUE constraint', async () => {
    const results = await Promise.allSettled([
      createWordCategory(env.DB, 'drawguess', '并发'),
      createWordCategory(env.DB, 'drawguess', '并发'),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected?.status === 'rejected' && rejected.reason).toBeInstanceOf(
      WordCategoryNameTakenError,
    );
    expect(await auditOperations('drawguess')).toEqual(['create']);
  });
});

describe('renameWordCategory', () => {
  it('renames in place and refuses a name another category holds', async () => {
    const first = await seedWordCategory('drawguess', '甲');
    const second = await seedWordCategory('drawguess', '乙');
    await expect(renameWordCategory(env.DB, 'drawguess', first.id, '甲新')).resolves.toEqual({
      id: first.id,
      name: '甲新',
    });
    // Renaming to its own current name is allowed.
    await expect(renameWordCategory(env.DB, 'drawguess', second.id, '乙')).resolves.toEqual(second);
    await expect(renameWordCategory(env.DB, 'drawguess', second.id, '甲新')).rejects.toBeInstanceOf(
      WordCategoryNameTakenError,
    );
    await expect(renameWordCategory(env.DB, 'drawguess', MISSING, '丙')).rejects.toBeInstanceOf(
      WordCategoryNotFoundError,
    );
  });
});

describe('reorderWordCategories', () => {
  it('applies a permutation and rejects anything else', async () => {
    const ids = (await listWordCategories(env.DB, 'decrypto')).map(({ id }) => id);
    const reversed = ids.toReversed();
    await reorderWordCategories(env.DB, 'decrypto', reversed);
    expect((await listWordCategories(env.DB, 'decrypto')).map(({ id }) => id)).toEqual(reversed);
    for (const bad of [
      reversed.slice(1),
      [...reversed, reversed[0]],
      // Same length, every id known, one listed twice and another left out.
      [reversed[0], ...reversed.slice(0, -1)],
      [...reversed.slice(1), 'missingCategory'],
    ]) {
      await expect(reorderWordCategories(env.DB, 'decrypto', bad)).rejects.toMatchObject({
        reason: 'orderNotPermutation',
      });
    }
    expect((await listWordCategories(env.DB, 'decrypto')).map(({ id }) => id)).toEqual(reversed);
    expect(await auditOperations('decrypto')).toEqual(['reorder']);
  });
});

describe('mergeWordCategory', () => {
  it('moves words, packs and submissions, rewrites submission content and deletes the source', async () => {
    const from = await seedWordCategory('drawguess', '源');
    const to = await seedWordCategory('drawguess', '目标');
    await insertDrawGuessWord('w1', from.id);
    await insertDrawGuessWord('w2', from.id);
    await insertDrawGuessPack('p1', from.id);
    await insertDrawGuessSubmission('s1', 'w1', from.id, 'published');
    await insertDrawGuessSubmission('s2', 'pending-1', from.id);
    const before = await readSubmission('s1');

    await expect(mergeWordCategory(env.DB, 'drawguess', from.id, to.id)).resolves.toEqual({
      words: 2,
      packs: 1,
      submissions: 2,
      searches: 0,
    });

    expect((await listWordCategories(env.DB, 'drawguess')).some(({ id }) => id === from.id)).toBe(
      false,
    );
    const summary = (await listWordCategorySummaries(env.DB, 'drawguess')).find(
      ({ id }) => id === to.id,
    );
    expect(summary).toMatchObject({ activeWords: 2, totalWords: 2, packs: 1, submissions: 2 });
    for (const id of ['s1', 's2']) {
      const row = await readSubmission(id);
      expect(row).toMatchObject({ category: to.id, material: to.id, verified: to.id });
    }
    const after = await readSubmission('s1');
    expect(after.hash).not.toBe(before.hash);
    expect(after.revision).toBe(before.revision + 1);
    expect(await auditOperations('drawguess')).toEqual([
      'create',
      'create',
      'mergeSubmissions',
      'merge',
    ]);
  });

  it('reports and audits the rows the final batch moved, including ones that joined after the count', async () => {
    const from = await seedWordCategory('drawguess', '并实源');
    const to = await seedWordCategory('drawguess', '并实目标');
    await insertDrawGuessWord('w1', from.id);
    await insertDrawGuessPack('p1', from.id);
    // A pack joins `from` after the reference count, while the batch runs: the packs UPDATE
    // that follows moves two rows where the count saw one.
    await env.DB.prepare(
      `CREATE TRIGGER test_join_pack AFTER UPDATE OF category ON drawguess_words
       WHEN OLD.id = 'w1' BEGIN
         INSERT INTO drawguess_word_packs
           (id, category, request_token, status, model, prompt_version, review_version, created_at)
         VALUES ('p2', OLD.category, 'token-p2', 'published', 'model', 'p', 'r', '${NOW}');
       END`,
    ).run();
    try {
      await expect(mergeWordCategory(env.DB, 'drawguess', from.id, to.id)).resolves.toEqual({
        words: 1,
        packs: 2,
        submissions: 0,
        searches: 0,
      });
    } finally {
      await env.DB.prepare('DROP TRIGGER test_join_pack').run();
    }
    expect(await auditDetails('merge')).toEqual([
      { fromName: '并实源', toName: '并实目标', words: 1, packs: 2, submissions: 0, searches: 0 },
    ]);
  });

  it('reports and audits the submissions the chunk rewrote, not the ones read before it', async () => {
    const from = await seedWordCategory('drawguess', '投实源');
    const to = await seedWordCategory('drawguess', '投实目标');
    await insertDrawGuessSubmission('s1', 'pending-1', from.id);
    await insertDrawGuessSubmission('s2', 'pending-2', from.id);
    // s2 reaches `to` on its own while the chunk runs, after the read planned both: its guarded
    // rewrite writes nothing, so one submission was moved by the merge.
    await env.DB.prepare(
      `CREATE TRIGGER test_move_s2 AFTER UPDATE OF category ON word_submission_items
       WHEN OLD.id = 's1' BEGIN
         UPDATE word_submission_items SET category = NEW.category WHERE id = 's2';
       END`,
    ).run();
    try {
      await expect(mergeWordCategory(env.DB, 'drawguess', from.id, to.id)).resolves.toEqual({
        words: 0,
        packs: 0,
        submissions: 1,
        searches: 0,
      });
    } finally {
      await env.DB.prepare('DROP TRIGGER test_move_s2').run();
    }
    expect(await auditDetails('mergeSubmissions')).toEqual([
      { done: 2, total: 2, words: 0, packs: 0, submissions: 1, searches: 0 },
    ]);
    expect(await auditDetails('merge')).toEqual([
      { fromName: '投实源', toName: '投实目标', words: 0, packs: 0, submissions: 1, searches: 0 },
    ]);
  });

  it('refuses a merge whose submission under review sits in a later chunk, moving none', async () => {
    const from = await seedWordCategory('drawguess', '后块审源');
    const to = await seedWordCategory('drawguess', '后块审目标');
    for (let index = 0; index < 150; index += 1) {
      const id = `bulk-${String(index).padStart(3, '0')}`;
      await insertDrawGuessSubmission(id, id, from.id, index === 149 ? 'reviewing' : 'pending');
    }
    await expect(mergeWordCategory(env.DB, 'drawguess', from.id, to.id)).rejects.toMatchObject({
      reason: 'submissionsReviewing',
    });
    const moved = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM word_submission_items WHERE category = ?',
    )
      .bind(to.id)
      .first<{ n: number }>();
    expect(moved?.n).toBe(0);
    expect(await auditOperations('drawguess')).toEqual(['create', 'create']);
  });

  it('audits each committed chunk of an interrupted merge, so a rerun adds up to what it rewrote', async () => {
    const from = await seedWordCategory('drawguess', '断并源');
    const to = await seedWordCategory('drawguess', '断并目标');
    // Inserted in reverse, with identities in reverse id order, so the chunks follow the ids and
    // not the insertion or an index order.
    for (let index = 149; index >= 0; index -= 1) {
      const id = `bulk-${String(index).padStart(3, '0')}`;
      await insertDrawGuessSubmission(id, `ident-${String(149 - index).padStart(3, '0')}`, from.id);
    }
    // bulk-149, in the second chunk, goes under review while the first chunk is rewritten.
    await withTrigger(
      'test_review_bulk_149',
      `CREATE TRIGGER test_review_bulk_149 AFTER UPDATE OF category ON word_submission_items
       WHEN OLD.id = 'bulk-000' BEGIN
         UPDATE word_submission_items SET status = 'reviewing' WHERE id = 'bulk-149';
       END`,
      async () => {
        const refused: unknown = await mergeWordCategory(env.DB, 'drawguess', from.id, to.id).then(
          () => null,
          (error: unknown) => error,
        );
        if (!(refused instanceof WordCategoryRequestError)) throw new Error('merge not refused');
        expect(refused.reason).toBe('submissionsReviewing');
        // The trigger's abort names the row that aborted; the refusal carries it and keeps the
        // abort as its cause.
        expect(refused.message).toMatch(/after 100 submissions: .*keep their category: bulk-149\b/);
        if (!(refused.cause instanceof Error)) throw new Error('refusal has no cause');
        expect(refused.cause.message).toMatch(/keep their category: bulk-149\b/);
      },
    );
    expect(await auditDetails('mergeSubmissions')).toEqual([
      { done: 100, total: 150, words: 0, packs: 0, submissions: 100, searches: 0 },
    ]);
    expect(await auditDetails('merge')).toEqual([]);
    const { results: chunkRows } = await env.DB.prepare(
      `SELECT category, target_category AS target FROM word_category_changes
       WHERE operation = 'mergeSubmissions'`,
    ).all<{ category: string; target: string }>();
    expect(chunkRows).toEqual([{ category: from.id, target: to.id }]);

    await env.DB.prepare(
      "UPDATE word_submission_items SET status = 'passed' WHERE id = 'bulk-149'",
    ).run();
    await expect(mergeWordCategory(env.DB, 'drawguess', from.id, to.id)).resolves.toMatchObject({
      submissions: 50,
    });
    const chunks = await auditDetails('mergeSubmissions');
    expect(chunks).toEqual([
      { done: 100, total: 150, words: 0, packs: 0, submissions: 100, searches: 0 },
      { done: 50, total: 50, words: 0, packs: 0, submissions: 50, searches: 0 },
    ]);
    const moved = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM word_submission_items WHERE category = ?',
    )
      .bind(to.id)
      .first<{ n: number }>();
    expect(moved?.n).toBe(150);
  });

  it('rewrites every submission across chunks', async () => {
    const from = await seedWordCategory('drawguess', '大源');
    const to = await seedWordCategory('drawguess', '大目标');
    const total = 230;
    for (let index = 0; index < total; index += 1) {
      await insertDrawGuessSubmission(`bulk-${index}`, `bulk-${index}`, from.id);
    }
    await expect(mergeWordCategory(env.DB, 'drawguess', from.id, to.id)).resolves.toMatchObject({
      submissions: total,
    });
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM word_submission_items
       WHERE category = ? AND json_extract(material_json, '$.category') = ?`,
    )
      .bind(to.id, to.id)
      .first<{ n: number }>();
    expect(row?.n).toBe(total);
    // Each chunk records how far this run has come, not the chunk's own size.
    expect(await auditDetails('mergeSubmissions')).toEqual([
      { done: 100, total, words: 0, packs: 0, submissions: 100, searches: 0 },
      { done: 200, total, words: 0, packs: 0, submissions: 100, searches: 0 },
      { done: 230, total, words: 0, packs: 0, submissions: 30, searches: 0 },
    ]);
  });

  it('refuses self-merges and submissions under review, changing nothing', async () => {
    const from = await seedWordCategory('drawguess', '审核中');
    const to = await seedWordCategory('drawguess', '审核目标');
    await insertDrawGuessWord('w1', from.id);
    await insertDrawGuessSubmission('s1', 'w1', from.id, 'reviewing');
    await expect(mergeWordCategory(env.DB, 'drawguess', from.id, from.id)).rejects.toMatchObject({
      reason: 'mergeIntoSelf',
    });
    await expect(mergeWordCategory(env.DB, 'drawguess', from.id, to.id)).rejects.toMatchObject({
      reason: 'submissionsReviewing',
    });
    expect(await readSubmission('s1')).toMatchObject({ category: from.id, material: from.id });
    expect((await listWordCategories(env.DB, 'drawguess')).some(({ id }) => id === from.id)).toBe(
      true,
    );
  });

  it('moves fibking search queries with the category', async () => {
    const from = await seedWordCategory('fibking', '搜索源');
    const to = await seedWordCategory('fibking', '搜索目标');
    const search = await addFibWordSearch(env.DB, from.id, '测试 搜索词');
    await expect(mergeWordCategory(env.DB, 'fibking', from.id, to.id)).resolves.toMatchObject({
      searches: 1,
    });
    const summary = (await listWordCategorySummaries(env.DB, 'fibking')).find(
      ({ id }) => id === to.id,
    );
    expect(summary?.searches).toEqual([search]);
  });
});

describe('moveWordsToCategory', () => {
  it('moves the named words and their submissions, leaving packs where they ran', async () => {
    const from = await seedWordCategory('drawguess', '搬出');
    const to = await seedWordCategory('drawguess', '搬入');
    await insertDrawGuessWord('w1', from.id);
    await insertDrawGuessWord('w2', from.id);
    await insertDrawGuessPack('p1', from.id);
    await insertDrawGuessSubmission('s1', 'w1', from.id, 'published');
    await expect(moveWordsToCategory(env.DB, 'drawguess', ['w1'], to.id)).resolves.toEqual({
      words: 1,
      packs: 0,
      submissions: 1,
      searches: 0,
    });
    const summaries = await listWordCategorySummaries(env.DB, 'drawguess');
    expect(summaries.find(({ id }) => id === from.id)).toMatchObject({ totalWords: 1, packs: 1 });
    expect(summaries.find(({ id }) => id === to.id)).toMatchObject({
      totalWords: 1,
      submissions: 1,
    });
    expect(await readSubmission('s1')).toMatchObject({
      category: to.id,
      material: to.id,
      verified: to.id,
    });
    // A rerun is a no-op.
    await expect(moveWordsToCategory(env.DB, 'drawguess', ['w1'], to.id)).resolves.toEqual({
      words: 0,
      packs: 0,
      submissions: 0,
      searches: 0,
    });
  });

  it('reports and audits the words and submissions the updates wrote, not the read-time plan', async () => {
    const from = await seedWordCategory('drawguess', '词实搬出');
    const to = await seedWordCategory('drawguess', '词实搬入');
    await insertDrawGuessWord('w1', from.id);
    await insertDrawGuessWord('w2', from.id);
    await insertDrawGuessSubmission('s1', 'w1', from.id, 'published');
    await insertDrawGuessSubmission('s2', 'w2', from.id, 'published');
    // w2 and s2 change between the read and the batch: each guarded write lands on one row
    // while the read planned two.
    await withUpdateSkipped('drawguess_words', 'w2', () =>
      withUpdateSkipped('word_submission_items', 's2', async () => {
        await expect(
          moveWordsToCategory(env.DB, 'drawguess', ['w1', 'w2'], to.id),
        ).resolves.toEqual({ words: 1, packs: 0, submissions: 1, searches: 0 });
      }),
    );
    expect(await auditDetails('moveWords')).toEqual([
      { identities: ['w1', 'w2'], words: 1, packs: 0, submissions: 1, searches: 0 },
    ]);
  });

  it('refuses unknown words and unknown targets', async () => {
    const to = await seedWordCategory('drawguess', '未知目标');
    await expect(
      moveWordsToCategory(env.DB, 'drawguess', ['nosuch'], to.id),
    ).rejects.toBeInstanceOf(WordCategoryRequestError);
    await expect(
      moveWordsToCategory(env.DB, 'drawguess', ['nosuch'], MISSING),
    ).rejects.toBeInstanceOf(WordCategoryNotFoundError);
  });
});

describe('movePacksToCategory', () => {
  async function packCategories(): Promise<Record<string, string>> {
    const { results } = await env.DB.prepare(
      "SELECT id, category FROM drawguess_word_packs WHERE id LIKE 'mp%' ORDER BY id",
    ).all<{ id: string; category: string }>();
    return Object.fromEntries(results.map((row) => [row.id, row.category]));
  }

  it('moves the named packs only, leaving words, submissions and the other packs', async () => {
    const from = await seedWordCategory('drawguess', '包搬出');
    const to = await seedWordCategory('drawguess', '包搬入');
    await insertDrawGuessWord('w1', from.id);
    await insertDrawGuessSubmission('s1', 'w1', from.id, 'published');
    await insertDrawGuessPack('mp1', from.id);
    await insertDrawGuessPack('mp2', from.id);
    await insertDrawGuessPack('mp3', from.id);
    await expect(
      movePacksToCategory(env.DB, 'drawguess', from.id, ['mp1', 'mp2', 'mp1'], to.id),
    ).resolves.toEqual({ words: 0, packs: 2, submissions: 0, searches: 0 });
    expect(await packCategories()).toEqual({ mp1: to.id, mp2: to.id, mp3: from.id });
    expect(await readSubmission('s1')).toMatchObject({ category: from.id, material: from.id });
    const summaries = await listWordCategorySummaries(env.DB, 'drawguess');
    expect(summaries.find(({ id }) => id === from.id)).toMatchObject({ totalWords: 1, packs: 1 });
    const audit = await env.DB.prepare(
      `SELECT category, target_category AS target, detail_json AS detail
       FROM word_category_changes WHERE operation = 'movePacks'`,
    ).all<{ category: string; target: string; detail: string }>();
    expect(audit.results).toEqual([
      {
        category: from.id,
        target: to.id,
        detail: JSON.stringify({
          packIds: ['mp1', 'mp2'],
          words: 0,
          packs: 2,
          submissions: 0,
          searches: 0,
        }),
      },
    ]);
    // A rerun of the committed move is a no-op, still audited.
    await expect(
      movePacksToCategory(env.DB, 'drawguess', from.id, ['mp1', 'mp2'], to.id),
    ).resolves.toEqual({ words: 0, packs: 0, submissions: 0, searches: 0 });
    expect(await auditOperations('drawguess')).toEqual([
      'create',
      'create',
      'movePacks',
      'movePacks',
    ]);
  });

  it('reports and audits the packs the update wrote, not the ones planned at read time', async () => {
    const from = await seedWordCategory('drawguess', '包实搬出');
    const to = await seedWordCategory('drawguess', '包实搬入');
    await insertDrawGuessPack('mp1', from.id);
    await insertDrawGuessPack('mp2', from.id);
    // mp2 leaves `from` between the read and the batch: the guarded UPDATE writes one row
    // while the read planned two.
    await withUpdateSkipped('drawguess_word_packs', 'mp2', async () => {
      await expect(
        movePacksToCategory(env.DB, 'drawguess', from.id, ['mp1', 'mp2'], to.id),
      ).resolves.toEqual({ words: 0, packs: 1, submissions: 0, searches: 0 });
    });
    expect(await packCategories()).toEqual({ mp1: to.id, mp2: from.id });
    expect(await auditDetails('movePacks')).toEqual([
      { packIds: ['mp1', 'mp2'], words: 0, packs: 1, submissions: 0, searches: 0 },
    ]);
  });

  it('refuses packs of another category or no category, and unknown categories, moving nothing', async () => {
    const from = await seedWordCategory('drawguess', '包来源');
    const to = await seedWordCategory('drawguess', '包目标');
    const other = await seedWordCategory('drawguess', '包别处');
    await insertDrawGuessPack('mp1', from.id);
    await insertDrawGuessPack('mp2', other.id);
    await expect(
      movePacksToCategory(env.DB, 'drawguess', from.id, ['mp1', 'mp2', 'nosuch'], to.id),
    ).rejects.toMatchObject({
      reason: 'packsNotFound',
      message: `drawguess "${from.id}" has no packs: mp2, nosuch`,
    });
    await expect(
      movePacksToCategory(env.DB, 'drawguess', from.id, ['mp1'], MISSING),
    ).rejects.toBeInstanceOf(WordCategoryNotFoundError);
    await expect(
      movePacksToCategory(env.DB, 'drawguess', MISSING, ['mp1'], to.id),
    ).rejects.toBeInstanceOf(WordCategoryNotFoundError);
    expect(await packCategories()).toEqual({ mp1: from.id, mp2: other.id });
    expect(await auditOperations('drawguess')).toEqual(['create', 'create', 'create']);
  });
});

describe('deleteWordCategory', () => {
  it('deletes an empty category and refuses one with references, reporting the counts', async () => {
    const empty = await seedWordCategory('drawguess', '空分类');
    const used = await seedWordCategory('drawguess', '有词分类');
    await insertDrawGuessWord('w1', used.id);
    await insertDrawGuessPack('p1', used.id);
    await deleteWordCategory(env.DB, 'drawguess', empty.id);
    const refusal = await deleteWordCategory(env.DB, 'drawguess', used.id).catch(
      (error: unknown) => error,
    );
    expect(refusal).toBeInstanceOf(WordCategoryInUseError);
    expect(refusal).toMatchObject({
      references: { words: 1, packs: 1, submissions: 0, searches: 0 },
    });
    const ids = (await listWordCategories(env.DB, 'drawguess')).map(({ id }) => id);
    expect(ids).not.toContain(empty.id);
    expect(ids).toContain(used.id);
    expect(await auditOperations('drawguess')).toEqual(['create', 'create', 'delete']);
  });
});

describe('addFibWordSearch', () => {
  it('appends queries with increasing ids and refuses other games and blank queries', async () => {
    const category = await seedWordCategory('fibking', '加搜索');
    const first = await addFibWordSearch(env.DB, category.id, '第一条 搜索');
    const second = await addFibWordSearch(env.DB, category.id, '第二条 搜索');
    expect(second.id).toBe(first.id + 1);
    await expect(addFibWordSearch(env.DB, category.id, '   ')).rejects.toThrow();
    const drawguess = await seedWordCategory('drawguess', '非瞎掰王');
    await expect(addFibWordSearch(env.DB, drawguess.id, '搜索')).rejects.toBeInstanceOf(
      WordCategoryNotFoundError,
    );
    expect(await auditOperations('fibking')).toEqual(['create', 'addSearch', 'addSearch']);
  });

  it('keeps a query append-only in D1: its text and id never change', async () => {
    const category = await seedWordCategory('fibking', '只追加');
    const search = await addFibWordSearch(env.DB, category.id, '原始 搜索');
    const updates = [
      env.DB.prepare('UPDATE fib_word_searches SET query = ? WHERE id = ?').bind('改过', search.id),
      env.DB.prepare('UPDATE fib_word_searches SET id = ? WHERE id = ?').bind(
        search.id + 100_000,
        search.id,
      ),
    ];
    for (const update of updates) await expect(update.run()).rejects.toThrow(/append-only/);
    const row = await env.DB.prepare('SELECT query FROM fib_word_searches WHERE id = ?')
      .bind(search.id)
      .first<{ query: string }>();
    expect(row?.query).toBe('原始 搜索');
  });
});

/** The same category id in another game: rows there must never count or move as this game's. */
async function mirrorCategory(game: GameWordGame, category: WordCategory): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO word_categories (game, id, name, sort_order)
     SELECT ?1, ?2, ?3, COALESCE(MAX(sort_order) + 1, 0) FROM word_categories WHERE game = ?1`,
  )
    .bind(game, category.id, category.name)
    .run();
}

describe('listWordCategorySummaries', () => {
  it("counts active words apart from all words, and only this game's submissions", async () => {
    const category = await seedWordCategory('drawguess', '统计');
    await mirrorCategory('undercover', category);
    await insertDrawGuessWord('w1', category.id);
    await insertDrawGuessWord('w2', category.id);
    await env.DB.prepare(
      "UPDATE drawguess_words SET status = 'disabled', disabled_at = ? WHERE id = 'w2'",
    )
      .bind(NOW)
      .run();
    await insertDrawGuessSubmission('s1', 'w1', category.id, 'published');
    await insertSubmissionOfGame('su', 'undercover', 'w1', category.id, 'published');
    const summary = (await listWordCategorySummaries(env.DB, 'drawguess')).find(
      ({ id }) => id === category.id,
    );
    expect(summary).toMatchObject({
      isAdult: false,
      activeWords: 1,
      totalWords: 2,
      submissions: 1,
    });
  });
});

describe('setWordCategoryAudience', () => {
  async function drawIndex(): Promise<{ is_adult: number; members: string }[]> {
    const { results } = await env.DB.prepare(
      "SELECT is_adult, members FROM word_draw_index WHERE pool = 'drawguess' ORDER BY is_adult",
    ).all<{ is_adult: number; members: string }>();
    return results;
  }

  it('marks a category adult with its audit row and re-files its words, and back', async () => {
    const category = await seedWordCategory('drawguess', '受众');
    await insertDrawGuessWord('w1', category.id);
    const ordinal = await env.DB.prepare(
      "SELECT draw_ordinal FROM drawguess_words WHERE id = 'w1'",
    ).first<{ draw_ordinal: number }>();
    const member = `,${String(ordinal?.draw_ordinal)},`;
    expect(await drawIndex()).toEqual([
      { is_adult: 0, members: member },
      { is_adult: 1, members: ',' },
    ]);

    await expect(setWordCategoryAudience(env.DB, 'drawguess', category.id, true)).resolves.toEqual({
      id: category.id,
      isAdult: true,
    });
    expect(await drawIndex()).toEqual([
      { is_adult: 0, members: ',' },
      { is_adult: 1, members: member },
    ]);
    const summary = (await listWordCategorySummaries(env.DB, 'drawguess')).find(
      ({ id }) => id === category.id,
    );
    expect(summary?.isAdult).toBe(true);

    await setWordCategoryAudience(env.DB, 'drawguess', category.id, false);
    expect(await drawIndex()).toEqual([
      { is_adult: 0, members: member },
      { is_adult: 1, members: ',' },
    ]);
    expect(await auditDetails('setAudience')).toEqual([
      { from: false, to: true },
      { from: true, to: false },
    ]);
  });

  it('refuses an unknown category without writing an audit row', async () => {
    await expect(
      setWordCategoryAudience(env.DB, 'drawguess', MISSING, true),
    ).rejects.toBeInstanceOf(WordCategoryNotFoundError);
    expect(await auditOperations('drawguess')).toEqual([]);
  });
});

describe('moveWordsToCategory submissions', () => {
  it('refuses a move whose submissions are under review, changing nothing', async () => {
    const from = await seedWordCategory('drawguess', '搬审核中');
    const to = await seedWordCategory('drawguess', '搬审核目标');
    await insertDrawGuessWord('w1', from.id);
    await insertDrawGuessSubmission('s1', 'w1', from.id, 'reviewing');
    const before = await readSubmission('s1');
    await expect(moveWordsToCategory(env.DB, 'drawguess', ['w1'], to.id)).rejects.toMatchObject({
      reason: 'submissionsReviewing',
    });
    expect(await readSubmission('s1')).toEqual(before);
    const summaries = await listWordCategorySummaries(env.DB, 'drawguess');
    expect(summaries.find(({ id }) => id === from.id)).toMatchObject({ totalWords: 1 });
    expect(summaries.find(({ id }) => id === to.id)).toMatchObject({ totalWords: 0 });
    expect(await auditDetails('moveWords')).toEqual([]);
  });

  it('lets a submission already in the target stay under review', async () => {
    const from = await seedWordCategory('drawguess', '已在目标源');
    const to = await seedWordCategory('drawguess', '已在目标');
    await insertDrawGuessWord('w1', from.id);
    await insertDrawGuessSubmission('s1', 'w1', to.id, 'reviewing');
    await expect(moveWordsToCategory(env.DB, 'drawguess', ['w1'], to.id)).resolves.toEqual({
      words: 1,
      packs: 0,
      submissions: 0,
      searches: 0,
    });
    expect(await readSubmission('s1')).toMatchObject({ category: to.id, revision: 0 });
  });

  it("reads only this game's submissions", async () => {
    const from = await seedWordCategory('drawguess', '本游戏源');
    const to = await seedWordCategory('drawguess', '本游戏目标');
    await mirrorCategory('undercover', from);
    await insertDrawGuessWord('w1', from.id);
    // Same identity and category id in undercover, under review: not this game's to move or wait on.
    await insertSubmissionOfGame('su1', 'undercover', 'w1', from.id, 'reviewing');
    await insertSubmissionOfGame('su2', 'undercover', 'only-undercover', from.id, 'published');
    await expect(moveWordsToCategory(env.DB, 'drawguess', ['w1'], to.id)).resolves.toMatchObject({
      words: 1,
    });
    await expect(
      moveWordsToCategory(env.DB, 'drawguess', ['only-undercover'], to.id),
    ).rejects.toMatchObject({ reason: 'wordsNotFound' });
  });
});

describe('movePacksToCategory source guard', () => {
  it('skips a pack that left the source after the read', async () => {
    const from = await seedWordCategory('drawguess', '包离开源');
    const to = await seedWordCategory('drawguess', '包离开目标');
    const other = await seedWordCategory('drawguess', '包离开别处');
    await insertDrawGuessPack('mp1', from.id);
    await insertDrawGuessPack('mp2', from.id);
    // The audit row is the batch's first statement: the trigger moves mp2 elsewhere after the
    // read planned it and before the guarded UPDATE runs.
    await withTrigger(
      'test_pack_leaves',
      `CREATE TRIGGER test_pack_leaves AFTER INSERT ON word_category_changes
       WHEN NEW.operation = 'movePacks' BEGIN
         UPDATE drawguess_word_packs SET category = '${other.id}' WHERE id = 'mp2';
       END`,
      async () => {
        await expect(
          movePacksToCategory(env.DB, 'drawguess', from.id, ['mp1', 'mp2'], to.id),
        ).resolves.toEqual({ words: 0, packs: 1, submissions: 0, searches: 0 });
      },
    );
    expect(await packCategories()).toEqual({ mp1: to.id, mp2: other.id });
  });
});

describe('mergeWordCategory leftovers', () => {
  it('fails fast when a submission joins the source during the chunks, merging nothing more', async () => {
    const from = await seedWordCategory('drawguess', '残留源');
    const to = await seedWordCategory('drawguess', '残留目标');
    const other = await seedWordCategory('drawguess', '残留别处');
    await insertDrawGuessWord('w1', from.id);
    await insertDrawGuessSubmission('s1', 's1', from.id);
    await insertDrawGuessSubmission('s2', 's2', other.id);
    // While s1 is rewritten, s2 joins `from`: the chunks never saw it.
    await withTrigger(
      'test_join_submission',
      `CREATE TRIGGER test_join_submission AFTER UPDATE OF category ON word_submission_items
       WHEN OLD.id = 's1' BEGIN
         UPDATE word_submission_items SET category = OLD.category WHERE id = 's2';
       END`,
      async () => {
        await expect(mergeWordCategory(env.DB, 'drawguess', from.id, to.id)).rejects.toThrow(
          `[FAIL-FAST] drawguess merge ${from.id}→${to.id} left 1 submissions behind`,
        );
      },
    );
    expect((await listWordCategories(env.DB, 'drawguess')).some(({ id }) => id === from.id)).toBe(
      true,
    );
    const summary = (await listWordCategorySummaries(env.DB, 'drawguess')).find(
      ({ id }) => id === from.id,
    );
    expect(summary).toMatchObject({ totalWords: 1, submissions: 1 });
    expect(await auditDetails('merge')).toEqual([]);
  });

  it("counts only this game's submissions as left behind", async () => {
    const from = await seedWordCategory('drawguess', '跨游戏源');
    const to = await seedWordCategory('drawguess', '跨游戏目标');
    await mirrorCategory('undercover', from);
    await insertSubmissionOfGame('su1', 'undercover', 'u1', from.id, 'published');
    await expect(mergeWordCategory(env.DB, 'drawguess', from.id, to.id)).resolves.toEqual({
      words: 0,
      packs: 0,
      submissions: 0,
      searches: 0,
    });
  });
});

describe('deleteWordCategory failures', () => {
  it('rethrows a failure that is not a foreign key refusal', async () => {
    const category = await seedWordCategory('drawguess', '删别的错');
    await withTrigger(
      'test_delete_boom',
      `CREATE TRIGGER test_delete_boom BEFORE DELETE ON word_categories
       WHEN OLD.id = '${category.id}' BEGIN SELECT RAISE(ABORT, 'boom'); END`,
      async () => {
        const error = await deleteWordCategory(env.DB, 'drawguess', category.id).catch(
          (caught: unknown) => caught,
        );
        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(WordCategoryInUseError);
        expect(String(error)).toContain('boom');
      },
    );
    expect((await listWordCategories(env.DB, 'drawguess')).map(({ id }) => id)).toContain(
      category.id,
    );
  });
});

describe('createWordCategory failures', () => {
  it('rethrows a failure that is not the name UNIQUE', async () => {
    await withTrigger(
      'test_create_boom',
      `CREATE TRIGGER test_create_boom BEFORE INSERT ON word_categories
       WHEN NEW.name = '建坏' BEGIN SELECT RAISE(ABORT, 'boom'); END`,
      async () => {
        const error = await createWordCategory(env.DB, 'drawguess', '建坏').catch(
          (caught: unknown) => caught,
        );
        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(WordCategoryNameTakenError);
        expect(String(error)).toContain('boom');
      },
    );
  });
});

describe('audit details', () => {
  it('records what create, rename, reorder, delete and addSearch changed', async () => {
    const created = await createWordCategory(env.DB, 'drawguess', '记录新建');
    await renameWordCategory(env.DB, 'drawguess', created.id, '记录改名');
    await deleteWordCategory(env.DB, 'drawguess', created.id);
    const reversed = (await listWordCategories(env.DB, 'decrypto'))
      .map(({ id }) => id)
      .toReversed();
    await reorderWordCategories(env.DB, 'decrypto', reversed);
    const fib = await seedWordCategory('fibking', '记录搜索');
    await addFibWordSearch(env.DB, fib.id, '记录 搜索');

    expect(await auditDetails('create')).toEqual([{ name: '记录新建' }, { name: '记录搜索' }]);
    expect(await auditDetails('rename')).toEqual([{ from: '记录新建', to: '记录改名' }]);
    expect(await auditDetails('delete')).toEqual([{ name: '记录改名' }]);
    expect(await auditDetails('reorder')).toEqual([{ ids: reversed }]);
    expect(await auditDetails('addSearch')).toEqual([{ query: '记录 搜索' }]);
  });
});

describe('submissions under review keep their category', () => {
  it('the D1 trigger refuses a category change under review, and only that', async () => {
    const from = await seedWordCategory('drawguess', '锁源');
    const to = await seedWordCategory('drawguess', '锁目标');
    await insertDrawGuessSubmission('s1', 's1', from.id, 'reviewing');
    await insertDrawGuessSubmission('s2', 's2', from.id);
    await expect(
      env.DB.prepare('UPDATE word_submission_items SET category = ? WHERE id = ?')
        .bind(to.id, 's1')
        .run(),
    ).rejects.toThrow(/under review keep their category: s1\b/);
    // Writing the category it already has is no change, so a submission under review lets it.
    await env.DB.prepare('UPDATE word_submission_items SET category = ? WHERE id = ?')
      .bind(from.id, 's1')
      .run();
    expect(await readSubmission('s1')).toMatchObject({ category: from.id });
    // The review itself still writes its outcome, and a submission not under review moves.
    await env.DB.prepare(
      "UPDATE word_submission_items SET status = 'passed' WHERE id = 's1'",
    ).run();
    await env.DB.prepare('UPDATE word_submission_items SET category = ? WHERE id = ?')
      .bind(to.id, 's2')
      .run();
    expect(await readSubmission('s2')).toMatchObject({ category: to.id });
  });

  it('refuses a word move whose submission went under review after the read, changing nothing', async () => {
    const from = await seedWordCategory('drawguess', '后审源');
    const to = await seedWordCategory('drawguess', '后审目标');
    await insertDrawGuessWord('w1', from.id);
    await insertDrawGuessWord('w2', from.id);
    await insertDrawGuessSubmission('s1', 'w1', from.id);
    await insertDrawGuessSubmission('s2', 'w2', from.id);
    // The words UPDATE runs before the submission rewrites in the batch: s2 goes under review
    // there, after the move read it as pending.
    await withTrigger(
      'test_review_s2',
      `CREATE TRIGGER test_review_s2 AFTER UPDATE OF category ON drawguess_words
       WHEN NEW.id = 'w2' BEGIN
         UPDATE word_submission_items SET status = 'reviewing' WHERE id = 's2';
       END`,
      async () => {
        // s2 went under review inside the batch that rolled back, so only the abort names it.
        const refused = moveWordsToCategory(env.DB, 'drawguess', ['w1', 'w2'], to.id);
        await expect(refused).rejects.toMatchObject({ reason: 'submissionsReviewing' });
        await expect(refused).rejects.toThrow(/keep their category: s2\b/);
      },
    );
    const { results } = await env.DB.prepare(
      "SELECT id, category FROM drawguess_words WHERE id IN ('w1', 'w2') ORDER BY id",
    ).all<{ id: string; category: string }>();
    expect(results).toEqual([
      { id: 'w1', category: from.id },
      { id: 'w2', category: from.id },
    ]);
    expect(await readSubmission('s1')).toMatchObject({ category: from.id, material: from.id });
    expect(await readSubmission('s2')).toMatchObject({ category: from.id, material: from.id });
    expect(await auditDetails('moveWords')).toEqual([]);
  });

  it('refuses a merge chunk whose submission went under review after the read', async () => {
    const from = await seedWordCategory('drawguess', '并审源');
    const to = await seedWordCategory('drawguess', '并审目标');
    await insertDrawGuessSubmission('s1', 's1', from.id);
    await insertDrawGuessSubmission('s2', 's2', from.id);
    await withTrigger(
      'test_review_merge_s2',
      `CREATE TRIGGER test_review_merge_s2 AFTER UPDATE OF category ON word_submission_items
       WHEN OLD.id = 's1' BEGIN
         UPDATE word_submission_items SET status = 'reviewing' WHERE id = 's2';
       END`,
      async () => {
        const refused = mergeWordCategory(env.DB, 'drawguess', from.id, to.id);
        await expect(refused).rejects.toMatchObject({ reason: 'submissionsReviewing' });
        await expect(refused).rejects.toThrow(/keep their category: s2\b/);
      },
    );
    expect(await readSubmission('s1')).toMatchObject({ category: from.id, material: from.id });
    expect(await readSubmission('s2')).toMatchObject({ category: from.id, material: from.id });
    expect((await listWordCategories(env.DB, 'drawguess')).some(({ id }) => id === from.id)).toBe(
      true,
    );
    expect(await auditDetails('mergeSubmissions')).toEqual([]);
    expect(await auditDetails('merge')).toEqual([]);
  });
});

describe('submission rewrite failures', () => {
  const boom = (name: string) =>
    `CREATE TRIGGER ${name} BEFORE UPDATE OF category ON word_submission_items
     WHEN OLD.id = 's1' BEGIN SELECT RAISE(ABORT, 'boom'); END`;
  /** Runs `act`, recording every error D1's `batch` rejects with, so a test can assert the very object is rethrown. */
  async function withD1Rejections(
    act: () => Promise<unknown>,
  ): Promise<{ error: unknown; rejections: unknown[] }> {
    const rejections: unknown[] = [];
    const batch = env.DB.batch.bind(env.DB);
    const spy = vi.spyOn(env.DB, 'batch').mockImplementation((statements) =>
      batch(statements).catch((caught: unknown) => {
        rejections.push(caught);
        throw caught;
      }),
    );
    try {
      const error = await act().then(
        () => undefined,
        (caught: unknown) => caught,
      );
      return { error, rejections };
    } finally {
      spy.mockRestore();
    }
  }

  it('rethrows a word move failure that is not the review trigger, changing nothing', async () => {
    const from = await seedWordCategory('drawguess', '搬别的错源');
    const to = await seedWordCategory('drawguess', '搬别的错目标');
    await insertDrawGuessWord('w1', from.id);
    await insertDrawGuessSubmission('s1', 'w1', from.id);
    await withTrigger('test_move_boom', boom('test_move_boom'), async () => {
      const { error, rejections } = await withD1Rejections(() =>
        moveWordsToCategory(env.DB, 'drawguess', ['w1'], to.id),
      );
      expect(rejections).toHaveLength(1);
      expect(String(rejections[0])).toContain('boom');
      // Rethrown unchanged: the very error object D1 rejected the batch with.
      expect(error).toBe(rejections[0]);
    });
    const word = await env.DB.prepare(
      "SELECT category FROM drawguess_words WHERE id = 'w1'",
    ).first<{
      category: string;
    }>();
    expect(word?.category).toBe(from.id);
    expect(await readSubmission('s1')).toMatchObject({ category: from.id, material: from.id });
    expect(await auditDetails('moveWords')).toEqual([]);
  });

  it('rethrows a merge chunk failure that is not the review trigger, changing nothing', async () => {
    const from = await seedWordCategory('drawguess', '并别的错源');
    const to = await seedWordCategory('drawguess', '并别的错目标');
    await insertDrawGuessSubmission('s1', 's1', from.id);
    await withTrigger('test_merge_boom', boom('test_merge_boom'), async () => {
      const { error, rejections } = await withD1Rejections(() =>
        mergeWordCategory(env.DB, 'drawguess', from.id, to.id),
      );
      expect(rejections).toHaveLength(1);
      expect(String(rejections[0])).toContain('boom');
      // Rethrown unchanged: the very error object D1 rejected the batch with.
      expect(error).toBe(rejections[0]);
    });
    expect(await readSubmission('s1')).toMatchObject({ category: from.id, material: from.id });
    expect((await listWordCategories(env.DB, 'drawguess')).some(({ id }) => id === from.id)).toBe(
      true,
    );
    expect(await auditDetails('mergeSubmissions')).toEqual([]);
    expect(await auditDetails('merge')).toEqual([]);
  });
});
