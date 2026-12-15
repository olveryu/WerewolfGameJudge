import { DatabaseSync } from 'node:sqlite';

import { GAME_WORD_GAMES } from '@game-judge/game-engine/product/wordSupply';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { applyMigrationsThrough, latestMigrationName } from './support/d1Migrations';

/**
 * word_category_counts is the only source of the admin library numbers, so it must equal a recount
 * of the tables it summarizes after every kind of write: inserts, status changes, re-reviews,
 * category moves and deletes, in every word and pack table and in the submission queue.
 */

const WORD_TABLES = {
  fibking: 'fib_words',
  undercover: 'undercover_word_pairs',
  drawguess: 'drawguess_words',
  decrypto: 'decrypto_words',
  drawbluff: 'drawbluff_words',
} as const;

const PACK_TABLES = {
  fibking: 'fib_word_packs',
  undercover: 'undercover_word_packs',
  drawguess: 'drawguess_word_packs',
  decrypto: 'decrypto_word_packs',
  drawbluff: 'drawbluff_word_packs',
} as const;

const STATUSES = [
  'pending',
  'approved',
  'reviewing',
  'passed',
  'rejected',
  'failed',
  'published',
  'dismissed',
  'unpublished',
  'duplicate',
] as const;

const PASSED_REVIEW = '{"passed":true}';
const FAILED_REVIEW = '{"passed":false}';

let database: DatabaseSync;

beforeEach(() => {
  database = new DatabaseSync(':memory:');
  database.exec('PRAGMA foreign_keys = ON');
  applyMigrationsThrough(database, latestMigrationName());
  database.exec(`
    INSERT INTO word_categories (game, id, name, sort_order)
      SELECT game, 'zzcountA', '计数甲', 900 FROM word_games;
    INSERT INTO word_categories (game, id, name, sort_order)
      SELECT game, 'zzcountB', '计数乙', 901 FROM word_games;
    INSERT INTO fib_word_supply_months (id, requests_reserved, published_count) VALUES ('2026-12', 0, 0);
    INSERT INTO word_submission_agents
      (id, name, description, games_json, status, daily_quota, pending_quota, created_at)
    VALUES ('counter-agent', 'Counter', '', '[]', 'active', 1000, 1000, 'now');
  `);
});

afterEach(() => {
  database.close();
});

function insertWord(game: (typeof GAME_WORD_GAMES)[number], id: string, category: string): void {
  const sql = {
    fibking: `INSERT INTO fib_words (id, word, core_meaning, usage_note, category, source, status, selection_key, created_at, activated_at)
      VALUES (?1, ?1, 'm', 'u', ?2, 'local', 'active', 0, 'now', 'now')`,
    undercover: `INSERT INTO undercover_word_pairs (id, word_a, word_b, category, status, created_at, reviewed_at, review_json)
      VALUES (?1, ?1 || '乙', ?1 || '甲', ?2, 'active', 'now', 'now', '{}')`,
    drawguess: `INSERT INTO drawguess_words (id, word, category, difficulty, status, created_at)
      VALUES (?1, ?1, ?2, 'easy', 'active', 'now')`,
    decrypto: `INSERT INTO decrypto_words (id, word, category, status, created_at)
      VALUES (?1, ?1, ?2, 'active', 'now')`,
    drawbluff: `INSERT INTO drawbluff_words (id, word, category, status, created_at)
      VALUES (?1, ?1, ?2, 'active', 'now')`,
  }[game];
  database.prepare(sql).run(id, category);
}

function insertPack(game: (typeof GAME_WORD_GAMES)[number], id: string, category: string): void {
  const sql =
    game === 'fibking'
      ? `INSERT INTO fib_word_packs (id, month_id, request_token, category, status, created_at)
          VALUES (?1, '2026-12', ?1, ?2, 'reserved', 'now')`
      : `INSERT INTO ${PACK_TABLES[game]}
          (id, category, request_token, status, model, prompt_version, review_version, created_at)
          VALUES (?1, ?2, ?1, 'reserved', 'model', 'prompt', 'review', 'now')`;
  database.prepare(sql).run(id, category);
}

function disableWord(game: (typeof GAME_WORD_GAMES)[number], id: string): void {
  // Each table records disabling with its own columns; only the status matters to the counters.
  const columns = new Set(
    database
      .prepare(`SELECT name FROM pragma_table_info('${WORD_TABLES[game]}')`)
      .all()
      .map((row) => String(row.name)),
  );
  const extra = [
    columns.has('disabled_at') ? ", disabled_at = 'now'" : '',
    columns.has('status_reason') ? ", status_reason = 'manual'" : '',
  ].join('');
  database
    .prepare(`UPDATE ${WORD_TABLES[game]} SET status = 'disabled'${extra} WHERE id = ?`)
    .run(id);
}

function recount(): unknown[] {
  return database
    .prepare('SELECT game, id FROM word_categories ORDER BY game, id')
    .all()
    .map((row) => {
      const game = String(row.game) as (typeof GAME_WORD_GAMES)[number];
      const category = String(row.id);
      const count = (sql: string, ...params: string[]): number =>
        Number(Object.values(database.prepare(sql).get(...params) ?? {})[0]);
      return {
        game,
        category,
        ...Object.fromEntries(
          STATUSES.map((status) => [
            `submissions_${status}`,
            count(
              'SELECT COUNT(*) FROM word_submission_items WHERE game = ? AND category = ? AND status = ?',
              game,
              category,
              status,
            ),
          ]),
        ),
        reviews_accepted: count(
          `SELECT COUNT(*) FROM word_submission_items WHERE game = ? AND category = ?
           AND review_json IS NOT NULL AND json_extract(review_json, '$.passed') = 1`,
          game,
          category,
        ),
        reviews_rejected: count(
          `SELECT COUNT(*) FROM word_submission_items WHERE game = ? AND category = ?
           AND review_json IS NOT NULL AND NOT IFNULL(json_extract(review_json, '$.passed') = 1, 0)`,
          game,
          category,
        ),
        words_active: count(
          `SELECT COUNT(*) FROM ${WORD_TABLES[game]} WHERE category = ? AND status = 'active'`,
          category,
        ),
        words_total: count(
          `SELECT COUNT(*) FROM ${WORD_TABLES[game]} WHERE category = ?`,
          category,
        ),
        packs: count(`SELECT COUNT(*) FROM ${PACK_TABLES[game]} WHERE category = ?`, category),
      };
    });
}

function counters(): unknown[] {
  return database
    .prepare('SELECT * FROM word_category_counts ORDER BY game, category')
    .all()
    .map((row) => ({ ...row }));
}

it('creates one zeroed counter row per category and removes it with the category', () => {
  database.exec(
    "INSERT INTO word_categories (game, id, name, sort_order) VALUES ('drawguess', 'zzfresh', '新类', 950)",
  );
  expect(
    database
      .prepare(
        "SELECT words_total, packs, submissions_pending FROM word_category_counts WHERE game = 'drawguess' AND category = 'zzfresh'",
      )
      .get(),
  ).toEqual({ words_total: 0, packs: 0, submissions_pending: 0 });
  database.exec("DELETE FROM word_categories WHERE game = 'drawguess' AND id = 'zzfresh'");
  expect(
    database
      .prepare("SELECT COUNT(*) AS n FROM word_category_counts WHERE category = 'zzfresh'")
      .get(),
  ).toEqual({ n: 0 });
  expect(counters()).toEqual(recount());
});

it.each(GAME_WORD_GAMES)('keeps %s counters equal to a recount through every write', (game) => {
  expect(counters()).toEqual(recount());
  const wordsTable = WORD_TABLES[game];
  const packsTable = PACK_TABLES[game];
  for (let index = 0; index < 6; index += 1) {
    insertWord(game, `计数词${index}`, index % 2 === 0 ? 'zzcountA' : 'zzcountB');
    insertPack(game, `count-pack-${index}`, 'zzcountA');
  }
  database
    .prepare(
      `INSERT INTO word_submission_batches (id, agent_id, game, idempotency_key, request_hash, created_at)
       VALUES ('count-batch', 'counter-agent', ?, 'count-key', 'hash', 'now')`,
    )
    .run(game);
  const item = database.prepare(`INSERT INTO word_submission_items
    (id, batch_id, game, client_item_id, identity, content_hash, title, category, material_json, status, review_json)
    VALUES (?, 'count-batch', ?, ?, ?, 'hash', '词', ?, '{}', ?, ?)`);
  STATUSES.forEach((status, index) => {
    const review = index % 3 === 0 ? null : index % 3 === 1 ? PASSED_REVIEW : FAILED_REVIEW;
    item.run(
      `item-${index}`,
      game,
      `client-${index}`,
      `identity-${index}`,
      'zzcountA',
      status,
      review,
    );
  });
  expect(counters()).toEqual(recount());

  disableWord(game, '计数词0');
  database.exec(
    `UPDATE ${wordsTable} SET category = 'zzcountB' WHERE id IN ('计数词2', '计数词0')`,
  );
  database.exec(`DELETE FROM ${wordsTable} WHERE id = '计数词4'`);
  database.exec(`UPDATE ${packsTable} SET category = 'zzcountB' WHERE id = 'count-pack-1'`);
  database.exec(`DELETE FROM ${packsTable} WHERE id = 'count-pack-2'`);
  database.exec(`UPDATE word_submission_items SET status = 'passed', review_json = '${PASSED_REVIEW}'
    WHERE id IN ('item-0', 'item-1')`);
  database.exec(
    `UPDATE word_submission_items SET review_json = '${FAILED_REVIEW}' WHERE id = 'item-4'`,
  );
  database.exec(`UPDATE word_submission_items SET review_json = NULL WHERE id = 'item-5'`);
  database.exec("UPDATE word_submission_items SET status = 'published' WHERE status = 'passed'");
  database.exec(`UPDATE word_submission_items SET category = 'zzcountB'
    WHERE id IN ('item-0', 'item-6', 'item-9')`);
  database.exec('UPDATE word_submission_items SET category = category, status = status');
  database.exec("DELETE FROM word_submission_items WHERE id IN ('item-7', 'item-8')");
  expect(counters()).toEqual(recount());
  expect(database.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
});

it('writes one counter row for a status change inside a category', () => {
  database.exec(`
    INSERT INTO word_submission_batches (id, agent_id, game, idempotency_key, request_hash, created_at)
    VALUES ('write-batch', 'counter-agent', 'drawguess', 'write-key', 'hash', 'now');
    INSERT INTO word_submission_items
      (id, batch_id, game, client_item_id, identity, content_hash, title, category, material_json, status)
    VALUES ('write-item', 'write-batch', 'drawguess', 'client', 'identity', 'hash', '词', 'zzcountA', '{}', 'passed');
  `);
  const before = database.prepare('SELECT total_changes() AS n').get();
  database.exec("UPDATE word_submission_items SET status = 'published' WHERE id = 'write-item'");
  const after = database.prepare('SELECT total_changes() AS n').get();
  // The item row, the counter row and the intake counters (published closes an open item: global
  // limits row; the counter agent's pending_count row).
  expect(Number(after?.n) - Number(before?.n)).toBe(4);
});
