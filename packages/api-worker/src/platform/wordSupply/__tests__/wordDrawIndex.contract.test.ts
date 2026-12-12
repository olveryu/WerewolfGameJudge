/**
 * Contract: the draw index always equals the drawable words of each game-owned
 * table. Triggers maintain it, so every write path (publication upserts,
 * re-review, seeds, fixtures) keeps it in step without calling shared code.
 */

import type { WordCategoryId } from '@game-judge/game-engine/product/wordSupply';
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

import { readWordCategoryIds } from '../../../../test/wordCategories';

const NOW = '2026-11-01T00:00:00.000Z';

async function indexMembers(pool: string): Promise<number[]> {
  const row = await env.DB.prepare('SELECT members FROM word_draw_index WHERE pool = ?')
    .bind(pool)
    .first<{ members: string }>();
  if (row === null) throw new Error(`Missing draw index row ${pool}`);
  expect(row.members.startsWith(',') && row.members.endsWith(',')).toBe(true);
  return row.members
    .split(',')
    .filter((token) => token.length > 0)
    .map(Number)
    .sort((left, right) => left - right);
}

async function ordinals(query: string, ...values: string[]): Promise<number[]> {
  const result = await env.DB.prepare(query)
    .bind(...values)
    .all<{ ordinal: number }>();
  return result.results.map((row) => row.ordinal).sort((left, right) => left - right);
}

async function insertDrawGuessWord(id: string, status: 'active' | 'disabled'): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO drawguess_words (id, word, pinyin_initials, category, difficulty, status, created_at, disabled_at)
     VALUES (?, ?, 'x', (SELECT id FROM word_categories WHERE game = 'drawguess' ORDER BY sort_order LIMIT 1), 'easy', ?, ?, ?)`,
  )
    .bind(id, `词${id}`, status, NOW, status === 'disabled' ? NOW : null)
    .run();
}

async function insertUndercoverPair(id: string, category: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO undercover_word_pairs (id, word_a, word_b, category, status, created_at, reviewed_at, review_json)
     VALUES (?, ?, ?, ?, 'active', ?, ?, '{}')`,
  )
    // word_a must sort before word_b (table CHECK).
    .bind(id, `乙${id}`, `甲${id}`, category, NOW, NOW)
    .run();
}

/** Decrypto and drawbluff share one word-table shape: id, word, category, status. */
async function insertPlainWord(
  table: 'decrypto_words' | 'drawbluff_words',
  id: string,
  status: 'active' | 'disabled',
): Promise<void> {
  const game = table === 'decrypto_words' ? 'decrypto' : 'drawbluff';
  // drawbluff_words pairs a disabled status with disabled_at (table CHECK); decrypto_words has no such column.
  const disabled =
    table === 'drawbluff_words'
      ? { column: ', disabled_at', value: ', ?', params: [status === 'disabled' ? NOW : null] }
      : { column: '', value: '', params: [] };
  await env.DB.prepare(
    `INSERT INTO ${table} (id, word, category, status, created_at${disabled.column})
     VALUES (?, ?, (SELECT id FROM word_categories WHERE game = ? ORDER BY sort_order LIMIT 1), ?, ?${disabled.value})`,
  )
    .bind(id, `词${id}`, game, status, NOW, ...disabled.params)
    .run();
}

async function insertFibWord(id: string, word: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO fib_words (id, word, core_meaning, usage_note, category, source, status,
       selection_key, created_at, activated_at)
     VALUES (?, ?, '用于验证抽词索引的核心含义。', '用于验证抽词索引的使用说明。',
       (SELECT id FROM word_categories WHERE game = 'fibking' ORDER BY sort_order LIMIT 1), 'gemini', 'active', 0, ?, ?)`,
  )
    .bind(id, word, NOW, NOW)
    .run();
}

async function sequenceFibWord(word: string): Promise<void> {
  await env.DB.prepare('INSERT INTO fib_word_sequence (word, published_at) VALUES (?, ?)')
    .bind(word, NOW)
    .run();
}

const drawGuessTruth = () =>
  ordinals("SELECT draw_ordinal AS ordinal FROM drawguess_words WHERE status = 'active'");
const undercoverTruth = () =>
  ordinals("SELECT draw_ordinal AS ordinal FROM undercover_word_pairs WHERE status = 'active'");
const decryptoTruth = () =>
  ordinals("SELECT draw_ordinal AS ordinal FROM decrypto_words WHERE status = 'active'");
const fibTruth = () =>
  ordinals(
    `SELECT sequence.id AS ordinal FROM fib_word_sequence AS sequence
     INNER JOIN fib_words AS word ON word.word = sequence.word WHERE word.status = 'active'`,
  );

/** Two seeded undercover categories; a pair's category never affects the draw index. */
let first: WordCategoryId;
let second: WordCategoryId;

beforeEach(async () => {
  const [one, two] = await readWordCategoryIds('undercover');
  if (one === undefined || two === undefined)
    throw new Error('Test database has fewer than two undercover categories');
  [first, second] = [one, two];
  await env.DB.batch(
    [
      'DELETE FROM fib_word_usages',
      'DELETE FROM fib_round_word_selections',
      'DELETE FROM undercover_round_word_selections',
      'DELETE FROM fib_words',
      'DELETE FROM fib_word_sequence',
      'DELETE FROM undercover_word_pairs',
      'DELETE FROM drawguess_words',
      'DELETE FROM drawbluff_words',
      'DELETE FROM decrypto_words',
    ].map((query) => env.DB.prepare(query)),
  );
});

describe('word draw index', () => {
  it('holds one row per pool, empty once every word is gone', async () => {
    const rows = await env.DB.prepare(
      'SELECT pool, members FROM word_draw_index ORDER BY pool',
    ).all<{ pool: string; members: string }>();
    expect(rows.results.map((row) => row.pool)).toEqual([
      'decrypto',
      'drawbluff',
      'drawguess',
      'fibking',
      'undercover',
    ]);
    expect(rows.results.every((row) => row.members === ',')).toBe(true);
  });

  it('tracks drawguess words through insert, disable, enable, upsert and delete', async () => {
    await insertDrawGuessWord('a', 'active');
    await insertDrawGuessWord('b', 'disabled');
    await insertDrawGuessWord('c', 'active');
    expect(await indexMembers('drawguess')).toEqual(await drawGuessTruth());
    expect(await drawGuessTruth()).toHaveLength(2);

    await env.DB.prepare(
      "UPDATE drawguess_words SET status = 'disabled', disabled_at = ? WHERE id = 'a'",
    )
      .bind(NOW)
      .run();
    expect(await indexMembers('drawguess')).toEqual(await drawGuessTruth());
    expect(await drawGuessTruth()).toHaveLength(1);

    // The publication upsert re-activates a known word and re-asserts an active one.
    for (const id of ['a', 'c']) {
      await env.DB.prepare(
        `INSERT INTO drawguess_words (id, word, pinyin_initials, category, difficulty, status, created_at, disabled_at)
         VALUES (?, ?, 'x', (SELECT id FROM word_categories WHERE game = 'drawguess' ORDER BY sort_order LIMIT 1), 'easy', 'active', ?, NULL)
         ON CONFLICT (id) DO UPDATE SET status = 'active', disabled_at = NULL`,
      )
        .bind(id, `词${id}`, NOW)
        .run();
    }
    expect(await indexMembers('drawguess')).toEqual(await drawGuessTruth());
    expect(await drawGuessTruth()).toHaveLength(2);

    await env.DB.prepare("DELETE FROM drawguess_words WHERE id = 'c'").run();
    expect(await indexMembers('drawguess')).toEqual(await drawGuessTruth());
    expect(await drawGuessTruth()).toHaveLength(1);
  });

  it('never reuses a drawguess ordinal, even after the newest word is deleted', async () => {
    await insertDrawGuessWord('first', 'active');
    await insertDrawGuessWord('second', 'active');
    const [, newest] = await drawGuessTruth();
    await env.DB.prepare("DELETE FROM drawguess_words WHERE id = 'second'").run();
    await insertDrawGuessWord('third', 'active');
    const [, replacement] = await drawGuessTruth();
    expect(newest).toBeDefined();
    expect(replacement).toBeGreaterThan(newest ?? Number.POSITIVE_INFINITY);
  });

  it.each([
    ['drawguess_words', (id: string) => insertDrawGuessWord(id, 'active')],
    ['undercover_word_pairs', (id: string) => insertUndercoverPair(id, first)],
    ['drawbluff_words', (id: string) => insertPlainWord('drawbluff_words', id, 'active')],
    ['decrypto_words', (id: string) => insertPlainWord('decrypto_words', id, 'active')],
  ] as const)('%s assigns an ordinal once and rejects changing it', async (table, insert) => {
    // The insert trigger assigns the ordinal by updating it from NULL: the guard lets that through.
    await insert('fixed');
    const assigned = await env.DB.prepare(
      `SELECT draw_ordinal FROM ${table} WHERE id = 'fixed'`,
    ).first<{ draw_ordinal: number | null }>();
    expect(assigned?.draw_ordinal).toEqual(expect.any(Number));
    await expect(
      env.DB.prepare(`UPDATE ${table} SET draw_ordinal = draw_ordinal + 100`).run(),
    ).rejects.toThrow(`${table}.draw_ordinal is immutable`);
  });

  it('tracks undercover pairs of every category in one pool', async () => {
    await insertUndercoverPair('first-1', first);
    await insertUndercoverPair('first-2', first);
    await insertUndercoverPair('second-1', second);
    expect(await indexMembers('undercover')).toEqual(await undercoverTruth());
    expect(await undercoverTruth()).toHaveLength(3);

    // Re-review through the publication upsert moves a pair to another category: the pool is
    // unchanged.
    await env.DB.prepare(
      `INSERT INTO undercover_word_pairs (id, word_a, word_b, category, status, created_at, reviewed_at, review_json)
       VALUES ('first-2', '乙first-2', '甲first-2', ?, 'active', ?, ?, '{}')
       ON CONFLICT (id) DO UPDATE SET category = excluded.category, status = 'active'`,
    )
      .bind(second, NOW, NOW)
      .run();
    expect(await indexMembers('undercover')).toEqual(await undercoverTruth());
    expect(await undercoverTruth()).toHaveLength(3);
    await env.DB.prepare(
      "UPDATE undercover_word_pairs SET status = 'disabled' WHERE id = 'second-1'",
    ).run();
    expect(await indexMembers('undercover')).toEqual(await undercoverTruth());
    expect(await undercoverTruth()).toHaveLength(2);
  });

  it('tracks decrypto words through insert, disable, enable, upsert and delete', async () => {
    await insertPlainWord('decrypto_words', 'a', 'active');
    await insertPlainWord('decrypto_words', 'b', 'disabled');
    await insertPlainWord('decrypto_words', 'c', 'active');
    expect(await indexMembers('decrypto')).toEqual(await decryptoTruth());
    expect(await decryptoTruth()).toHaveLength(2);

    await env.DB.prepare("UPDATE decrypto_words SET status = 'disabled' WHERE id = 'a'").run();
    expect(await indexMembers('decrypto')).toEqual(await decryptoTruth());
    expect(await decryptoTruth()).toHaveLength(1);

    await env.DB.prepare(
      `INSERT INTO decrypto_words (id, word, category, status, created_at)
       VALUES ('a', '词a', (SELECT id FROM word_categories WHERE game = 'decrypto' ORDER BY sort_order LIMIT 1), 'active', ?)
       ON CONFLICT (id) DO UPDATE SET status = 'active'`,
    )
      .bind(NOW)
      .run();
    expect(await indexMembers('decrypto')).toEqual(await decryptoTruth());
    expect(await decryptoTruth()).toHaveLength(2);

    await env.DB.prepare("DELETE FROM decrypto_words WHERE id = 'c'").run();
    expect(await indexMembers('decrypto')).toEqual(await decryptoTruth());
    expect(await decryptoTruth()).toHaveLength(1);
  });

  it('draws a fibking question only while it is active and sequenced', async () => {
    await insertFibWord('unsequenced', '射覆');
    expect(await indexMembers('fibking')).toEqual([]);

    await sequenceFibWord('射覆');
    await sequenceFibWord('却扇');
    expect(await indexMembers('fibking')).toEqual(await fibTruth());
    expect(await fibTruth()).toHaveLength(1);

    // A word approved after its sequence position already exists keeps that position.
    await insertFibWord('late', '却扇');
    expect(await indexMembers('fibking')).toEqual(await fibTruth());
    expect(await fibTruth()).toHaveLength(2);

    await env.DB.prepare(
      "UPDATE fib_words SET status = 'disabled', disabled_at = ?, status_reason = 'test' WHERE id = 'late'",
    )
      .bind(NOW)
      .run();
    expect(await indexMembers('fibking')).toEqual(await fibTruth());
    expect(await fibTruth()).toHaveLength(1);

    await env.DB.prepare(
      "UPDATE fib_words SET status = 'active', disabled_at = NULL, status_reason = NULL WHERE id = 'late'",
    ).run();
    expect(await indexMembers('fibking')).toEqual(await fibTruth());
    expect(await fibTruth()).toHaveLength(2);

    await env.DB.prepare("DELETE FROM fib_word_sequence WHERE word = '射覆'").run();
    expect(await indexMembers('fibking')).toEqual(await fibTruth());
    expect(await fibTruth()).toHaveLength(1);
  });
});
