/**
 * Contract: the draw index always equals the drawable words of each game-owned
 * table, split into two rows per pool by the audience (`word_categories.is_adult`)
 * of each word's category. Triggers maintain it, so every write path (publication
 * upserts, re-review, category moves, audience switches, seeds, fixtures) keeps it
 * in step without calling shared code.
 */

import type { WordCategoryId } from '@game-judge/game-engine/product/wordSupply';
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { readWordCategoryIds } from '../../../../test/wordCategories';

const NOW = '2026-11-01T00:00:00.000Z';

/** Members of one audience row; the general row (`is_adult = 0`) unless asked otherwise. */
async function indexMembers(pool: string, isAdult: 0 | 1 = 0): Promise<number[]> {
  const row = await env.DB.prepare(
    'SELECT members FROM word_draw_index WHERE pool = ? AND is_adult = ?',
  )
    .bind(pool, isAdult)
    .first<{ members: string }>();
  if (row === null) throw new Error(`Missing draw index row ${pool}/${isAdult}`);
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

const FIRST_CATEGORY = (game: string) =>
  `(SELECT id FROM word_categories WHERE game = '${game}' ORDER BY sort_order LIMIT 1)`;

async function insertDrawGuessWord(
  id: string,
  status: 'active' | 'disabled',
  category: string | null = null,
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO drawguess_words (id, word, category, difficulty, status, created_at, disabled_at)
     VALUES (?, ?, COALESCE(?, ${FIRST_CATEGORY('drawguess')}), 'easy', ?, ?, ?)`,
  )
    .bind(id, `词${id}`, category, status, NOW, status === 'disabled' ? NOW : null)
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
  category: string | null = null,
): Promise<void> {
  const game = table === 'decrypto_words' ? 'decrypto' : 'drawbluff';
  // drawbluff_words pairs a disabled status with disabled_at (table CHECK); decrypto_words has no such column.
  const disabled =
    table === 'drawbluff_words'
      ? { column: ', disabled_at', value: ', ?', params: [status === 'disabled' ? NOW : null] }
      : { column: '', value: '', params: [] };
  await env.DB.prepare(
    `INSERT INTO ${table} (id, word, category, status, created_at${disabled.column})
     VALUES (?, ?, COALESCE(?, (SELECT id FROM word_categories WHERE game = ? ORDER BY sort_order LIMIT 1)), ?, ?${disabled.value})`,
  )
    .bind(id, `词${id}`, category, game, status, NOW, ...disabled.params)
    .run();
}

async function insertFibWord(
  id: string,
  word: string,
  category: string | null = null,
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO fib_words (id, word, core_meaning, usage_note, category, source, status,
       selection_key, created_at, activated_at)
     VALUES (?, ?, '用于验证抽词索引的核心含义。', '用于验证抽词索引的使用说明。',
       COALESCE(?, ${FIRST_CATEGORY('fibking')}), 'gemini', 'active', 0, ?, ?)`,
  )
    .bind(id, word, category, NOW, NOW)
    .run();
}

async function setAudience(game: string, category: string, isAdult: boolean): Promise<void> {
  await env.DB.prepare('UPDATE word_categories SET is_adult = ? WHERE game = ? AND id = ?')
    .bind(isAdult ? 1 : 0, game, category)
    .run();
}

async function ordinalOf(table: string, id: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT draw_ordinal FROM ${table} WHERE id = ?`)
    .bind(id)
    .first<{ draw_ordinal: number }>();
  if (row === null) throw new Error(`Missing ${table} row ${id}`);
  return row.draw_ordinal;
}

async function fibOrdinalOf(word: string): Promise<number> {
  const row = await env.DB.prepare('SELECT id FROM fib_word_sequence WHERE word = ?')
    .bind(word)
    .first<{ id: number }>();
  if (row === null) throw new Error(`Missing fib sequence ${word}`);
  return row.id;
}

const sorted = (values: readonly number[]) => [...values].sort((left, right) => left - right);

async function audiences(pool: string): Promise<{ general: number[]; adult: number[] }> {
  return { general: await indexMembers(pool, 0), adult: await indexMembers(pool, 1) };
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
      'UPDATE word_categories SET is_adult = 0 WHERE is_adult = 1',
    ].map((query) => env.DB.prepare(query)),
  );
});

describe('word draw index', () => {
  it('holds a general and an adult row per pool, empty once every word is gone', async () => {
    const rows = await env.DB.prepare(
      'SELECT pool, is_adult, members FROM word_draw_index ORDER BY pool, is_adult',
    ).all<{ pool: string; is_adult: number; members: string }>();
    expect(rows.results.map((row) => `${row.pool}/${row.is_adult}`)).toEqual(
      ['decrypto', 'drawbluff', 'drawguess', 'fibking', 'undercover'].flatMap((pool) => [
        `${pool}/0`,
        `${pool}/1`,
      ]),
    );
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
        `INSERT INTO drawguess_words (id, word, category, difficulty, status, created_at, disabled_at)
         VALUES (?, ?, (SELECT id FROM word_categories WHERE game = 'drawguess' ORDER BY sort_order LIMIT 1), 'easy', 'active', ?, NULL)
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

  /** Tables whose CHECK pairs a disabled status with `disabled_at`. */
  const TABLES_WITH_DISABLED_AT: ReadonlySet<string> = new Set([
    'drawguess_words',
    'drawbluff_words',
  ]);
  type AudienceTable =
    'drawguess_words' | 'undercover_word_pairs' | 'drawbluff_words' | 'decrypto_words';
  const AUDIENCE_TABLES: readonly (readonly [
    'drawguess' | 'undercover' | 'drawbluff' | 'decrypto',
    AudienceTable,
    (id: string, category: string) => Promise<void>,
  ])[] = [
    ['drawguess', 'drawguess_words', (id, category) => insertDrawGuessWord(id, 'active', category)],
    ['undercover', 'undercover_word_pairs', (id, category) => insertUndercoverPair(id, category)],
    [
      'drawbluff',
      'drawbluff_words',
      (id, category) => insertPlainWord('drawbluff_words', id, 'active', category),
    ],
    [
      'decrypto',
      'decrypto_words',
      (id, category) => insertPlainWord('decrypto_words', id, 'active', category),
    ],
  ];

  it.each(AUDIENCE_TABLES)(
    '%s files each word under its category audience through every write path',
    async (pool, table, insert) => {
      const [general, adult, otherGeneral] = await readWordCategoryIds(pool);
      if (otherGeneral === undefined) throw new Error(`Need three ${pool} categories`);
      await setAudience(pool, adult, true);
      await insert('g', general);
      await insert('a', adult);
      const [g, a] = [await ordinalOf(table, 'g'), await ordinalOf(table, 'a')];
      expect(await audiences(pool)).toEqual({ general: [g], adult: [a] });

      // A move between two general categories leaves both rows as they are.
      await env.DB.prepare(`UPDATE ${table} SET category = ? WHERE id = 'g'`)
        .bind(otherGeneral)
        .run();
      expect(await audiences(pool)).toEqual({ general: [g], adult: [a] });

      // A move across audiences (the path moveWords and merge take) crosses rows.
      await env.DB.prepare(`UPDATE ${table} SET category = ? WHERE id = 'g'`).bind(adult).run();
      expect(await audiences(pool)).toEqual({ general: [], adult: sorted([g, a]) });

      // Switching the category's audience moves every active word it holds.
      await setAudience(pool, adult, false);
      expect(await audiences(pool)).toEqual({ general: sorted([g, a]), adult: [] });
      await setAudience(pool, adult, true);
      expect(await audiences(pool)).toEqual({ general: [], adult: sorted([g, a]) });

      // Disabled words leave whichever row holds them; delete removes from both.
      const disabledAt = TABLES_WITH_DISABLED_AT.has(table) ? ', disabled_at = ?' : '';
      await env.DB.prepare(`UPDATE ${table} SET status = 'disabled'${disabledAt} WHERE id = 'a'`)
        .bind(...(disabledAt === '' ? [] : [NOW]))
        .run();
      expect(await audiences(pool)).toEqual({ general: [], adult: [g] });
      await env.DB.prepare(`DELETE FROM ${table} WHERE id = 'g'`).run();
      expect(await audiences(pool)).toEqual({ general: [], adult: [] });
    },
  );

  it('re-files an undercover pair whose publication upsert moves it across audiences', async () => {
    await setAudience('undercover', second, true);
    await insertUndercoverPair('pair', first);
    const ordinal = await ordinalOf('undercover_word_pairs', 'pair');
    expect(await audiences('undercover')).toEqual({ general: [ordinal], adult: [] });
    await env.DB.prepare(
      `INSERT INTO undercover_word_pairs (id, word_a, word_b, category, status, created_at, reviewed_at, review_json)
       VALUES ('pair', '乙pair', '甲pair', ?, 'active', ?, ?, '{}')
       ON CONFLICT (id) DO UPDATE SET category = excluded.category, status = 'active'`,
    )
      .bind(second, NOW, NOW)
      .run();
    expect(await audiences('undercover')).toEqual({ general: [], adult: [ordinal] });
  });

  it('files a fibking question by its active word category, through sequence, move and rename', async () => {
    const [general, adult] = await readWordCategoryIds('fibking');
    await setAudience('fibking', adult, true);
    await insertFibWord('adult-word', '射覆', adult);
    await sequenceFibWord('射覆');
    const ordinal = await fibOrdinalOf('射覆');
    expect(await audiences('fibking')).toEqual({ general: [], adult: [ordinal] });

    await env.DB.prepare("UPDATE fib_words SET category = ? WHERE id = 'adult-word'")
      .bind(general)
      .run();
    expect(await audiences('fibking')).toEqual({ general: [ordinal], adult: [] });

    await env.DB.prepare("UPDATE fib_words SET category = ? WHERE id = 'adult-word'")
      .bind(adult)
      .run();
    expect(await audiences('fibking')).toEqual({ general: [], adult: [ordinal] });

    await setAudience('fibking', adult, false);
    expect(await audiences('fibking')).toEqual({ general: [ordinal], adult: [] });
    await setAudience('fibking', adult, true);
    expect(await audiences('fibking')).toEqual({ general: [], adult: [ordinal] });

    // Renaming the word to one without a sequence position takes it out of the draw.
    await env.DB.prepare("UPDATE fib_words SET word = '却扇' WHERE id = 'adult-word'").run();
    expect(await audiences('fibking')).toEqual({ general: [], adult: [] });
    expect(await indexMembers('fibking', 1)).toEqual(await fibTruth());
  });

  it('keeps the other pools untouched when one category switches audience', async () => {
    const [drawguessCategory] = await readWordCategoryIds('drawguess');
    await insertDrawGuessWord('dg', 'active', drawguessCategory);
    await insertPlainWord('decrypto_words', 'dc', 'active');
    const before = await env.DB.prepare(
      "SELECT pool, is_adult, members FROM word_draw_index WHERE pool <> 'drawguess' ORDER BY pool, is_adult",
    ).all();
    await setAudience('drawguess', drawguessCategory, true);
    const after = await env.DB.prepare(
      "SELECT pool, is_adult, members FROM word_draw_index WHERE pool <> 'drawguess' ORDER BY pool, is_adult",
    ).all();
    expect(after.results).toEqual(before.results);
    expect(await audiences('drawguess')).toEqual({
      general: [],
      adult: [await ordinalOf('drawguess_words', 'dg')],
    });
  });

  // The word row and its index entry, plus the two word_category_counts rows of the move.
  const WITHIN_AUDIENCE_WRITES = 4;
  const SWITCH_WRITES = 3;
  it('writes no index row for a move inside one audience and three for a move across', async () => {
    const [general, adult, otherGeneral] = await readWordCategoryIds('drawguess');
    if (otherGeneral === undefined) throw new Error('Need three drawguess categories');
    await setAudience('drawguess', adult, true);
    await insertDrawGuessWord('w', 'active', general);
    const counting = createRowCountingDb(env.DB);
    const written = async (query: string, ...values: unknown[]): Promise<number> => {
      counting.reset();
      await counting.db
        .prepare(query)
        .bind(...values)
        .run();
      return counting.counts.rowsWritten;
    };
    // The word row, its column index entry and the two category counter rows; no word_draw_index row.
    const withinAudience = await written(
      "UPDATE drawguess_words SET category = ? WHERE id = 'w'",
      otherGeneral,
    );
    const acrossAudience = await written(
      "UPDATE drawguess_words SET category = ? WHERE id = 'w'",
      adult,
    );
    // Crossing audiences runs the update trigger: its removal rewrites both index rows of the
    // pool and its append rewrites the new audience's row.
    expect(withinAudience).toBe(WITHIN_AUDIENCE_WRITES);
    expect(acrossAudience - withinAudience).toBe(3);
    // An audience switch writes the category row and recomputes the pool's two index rows.
    const switchWrites = await written(
      "UPDATE word_categories SET is_adult = 0 WHERE game = 'drawguess' AND id = ?",
      adult,
    );
    expect(switchWrites).toBe(SWITCH_WRITES);
  });
});
