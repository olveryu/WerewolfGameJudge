import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync, type StatementSync } from 'node:sqlite';

import {
  isWellFormedCatalogName,
  isWellFormedGameId,
  isWellFormedWordCategoryId,
} from '@game-judge/game-engine/platform/protocol/catalogIds';
import { GAME_TYPES } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { GAME_WORD_GAMES } from '@game-judge/game-engine/product/wordSupply';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyMigrationsThrough, latestMigrationName } from './support/d1Migrations';

/**
 * Code is the single authority for the game list: game_types / word_games are its projection, and
 * a constant added in code without the matching INSERT migration (or the reverse) fails here.
 * Word categories are the opposite: word_categories is the authority (admins create and delete
 * them at runtime), so these checks pin only the rules every category row obeys — the shape
 * CHECKs, the foreign keys of everything that references a category, and the undercover draw
 * partitions that follow the table. Probe ids below exist only inside this test.
 */

let database: DatabaseSync;

beforeEach(() => {
  database = new DatabaseSync(':memory:');
  database.exec('PRAGMA foreign_keys = ON');
  applyMigrationsThrough(database, latestMigrationName());
});

afterEach(() => {
  database.close();
});

function column(sql: string, ...params: string[]): unknown[] {
  return database
    .prepare(sql)
    .all(...params)
    .map((row) => Object.values(row)[0]);
}

function expectRejected(sql: string): void {
  expect(() => database.exec(sql)).toThrow(
    /FOREIGN KEY constraint failed|NOT NULL constraint failed/,
  );
}

describe('D1 catalog projection', () => {
  it('game_types rows equal GAME_TYPES in order', () => {
    expect(column('SELECT id FROM game_types ORDER BY sort_order')).toEqual([...GAME_TYPES]);
    expect(column('SELECT sort_order FROM game_types ORDER BY sort_order')).toEqual(
      GAME_TYPES.map((_, index) => index),
    );
  });

  it('word_games rows equal GAME_WORD_GAMES', () => {
    expect(column('SELECT game FROM word_games ORDER BY game')).toEqual(
      [...GAME_WORD_GAMES].sort(),
    );
  });

  it('undercover draw partitions are exactly the undercover categories plus all', () => {
    expect(
      column(
        "SELECT partition_key FROM word_draw_index WHERE pool = 'undercover' ORDER BY partition_key",
      ),
    ).toEqual(
      ['all', ...column("SELECT id FROM word_categories WHERE game = 'undercover'")].sort(),
    );
    database.exec(
      "INSERT INTO word_categories (game, id, name, sort_order) VALUES ('undercover', 'zzprobe', '探针', 999)",
    );
    expect(
      column(
        "SELECT members FROM word_draw_index WHERE pool = 'undercover' AND partition_key = 'zzprobe'",
      ),
    ).toEqual([',']);
    database.exec("DELETE FROM word_categories WHERE game = 'undercover' AND id = 'zzprobe'");
    expect(
      column(
        "SELECT COUNT(*) FROM word_draw_index WHERE pool = 'undercover' AND partition_key = 'zzprobe'",
      ),
    ).toEqual([0]);
  });

  it('rejects unregistered games and foreign categories', () => {
    database.exec(`
      INSERT INTO users (id) VALUES ('probe-user');
    `);
    expectRejected(`
      INSERT INTO rooms (id, code, game_type, host_user_id, creation_id, config_json, status, created_at, updated_at)
      VALUES ('r', '1234', 'nosuchgame', 'probe-user', 'c', '{}', 'active', 'now', 'now')`);
    expectRejected(
      "INSERT INTO word_seen (user_id, pool, seen) VALUES ('probe-user', 'werewolf', ',')",
    );
    expectRejected(
      "INSERT INTO word_categories (game, id, name, sort_order) VALUES ('werewolf', 'probe', '探针', 0)",
    );
    expectRejected(
      "INSERT INTO decrypto_words (id, word, category, status, created_at) SELECT 'w1', '探针', id, 'active', 'now' FROM word_categories WHERE game = 'fibking' LIMIT 1",
    );
    expectRejected(
      "INSERT INTO decrypto_words (id, word, category, status, created_at) VALUES ('w2', '探针二', 'nosuch', 'active', 'now')",
    );
    expectRejected(
      "INSERT INTO fib_words (id, word, core_meaning, usage_note, category, source, status, selection_key, created_at, activated_at) VALUES ('f1', '探针', 'm', 'u', NULL, 'local', 'active', 0, 'now', 'now')",
    );
  });

  it('every word and pack table accepts a new category and rejects an unregistered one', () => {
    database.exec(`INSERT INTO word_categories (game, id, name, sort_order)
      SELECT game, 'zzprobe', '探针', 999 FROM word_games`);
    const rows = {
      decryptoWord: `INSERT INTO decrypto_words (id, word, category, status, created_at)
        VALUES ('probe', '探针', ?, 'active', 'now')`,
      decryptoPack: `INSERT INTO decrypto_word_packs
        (id, category, request_token, status, model, prompt_version, review_version, created_at)
        VALUES ('probe', ?, 'request', 'reserved', 'model', 'prompt', 'review', 'now')`,
      drawguessWord: `INSERT INTO drawguess_words (id, word, pinyin_initials, category, difficulty, status, created_at)
        VALUES ('probe', '探针', 't z', ?, 'easy', 'active', 'now')`,
      undercoverPair: `INSERT INTO undercover_word_pairs (id, word_a, word_b, category, status, created_at, reviewed_at, review_json)
        VALUES ('probe', '乙', '甲', ?, 'active', 'now', 'now', '{}')`,
      fibWord: `INSERT INTO fib_words (id, word, core_meaning, usage_note, category, source, status, selection_key, created_at, activated_at)
        VALUES ('probe', '探针', 'm', 'u', ?, 'local', 'active', 0, 'now', 'now')`,
      fibSearch: `INSERT INTO fib_word_searches (id, category, query, created_at)
        VALUES (100000, ?, '探针 搜索词', 'now')`,
    } as const;
    for (const [table, sql] of Object.entries(rows)) {
      expect(() => database.prepare(sql).run('nosuch'), table).toThrow(
        /FOREIGN KEY constraint failed/,
      );
      expect(() => database.prepare(sql).run('zzprobe'), table).not.toThrow();
    }
  });

  it('E2E D1 fixtures load on the full migration chain without foreign-key violations', () => {
    // Fixtures must carry catalog ids, not display labels: before 0095/0096 the word tables had no
    // category CHECK, so fib 'literary' and the drawguess Chinese labels loaded fine and only the
    // new (game, category) foreign key exposed them. Same order as scripts/setup-e2e-api.mjs
    // (fib → undercover → drawguess); alphabetical order would be drawguess → fib → undercover.
    const fixtures = [
      'e2e/fixtures/fib-word-pool.sql',
      'e2e/fixtures/undercover-word-pool.sql',
      'e2e/fixtures/drawguess-word-pool.sql',
    ] as const;
    expect(
      readdirSync('e2e/fixtures')
        .filter((name) => name.endsWith('.sql'))
        .map((name) => `e2e/fixtures/${name}`)
        .sort(),
    ).toEqual([...fixtures].sort());
    for (const fixture of fixtures) {
      try {
        database.exec(readFileSync(fixture, 'utf8'));
      } catch (error) {
        throw new Error(`E2E fixture ${fixture} failed on ${latestMigrationName()}`, {
          cause: error,
        });
      }
    }
    expect(database.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it.each([
    [
      'decrypto',
      "INSERT INTO decrypto_words (id, word, category, status, created_at) VALUES ('w1', '探针', 'zzprobe', 'active', 'now')",
    ],
    [
      'drawguess',
      "INSERT INTO drawguess_words (id, word, pinyin_initials, category, difficulty, status, created_at) VALUES ('w1', '探针', 't z', 'zzprobe', 'easy', 'active', 'now')",
    ],
    [
      'undercover',
      "INSERT INTO undercover_word_pairs (id, word_a, word_b, category, status, created_at, reviewed_at, review_json) VALUES ('w1', '乙', '甲', 'zzprobe', 'active', 'now', 'now', '{}')",
    ],
    [
      'fibking',
      "INSERT INTO fib_words (id, word, core_meaning, usage_note, category, source, status, selection_key, created_at, activated_at) VALUES ('w1', '探针', 'm', 'u', 'zzprobe', 'local', 'active', 0, 'now', 'now')",
    ],
    [
      'fibking',
      "INSERT INTO fib_word_searches (id, category, query, created_at) VALUES (100000, 'zzprobe', '探针 搜索词', 'now')",
    ],
  ] as const)('keeps a %s category that a row still references', (game, reference) => {
    database.exec(
      `INSERT INTO word_categories (game, id, name, sort_order) VALUES ('${game}', 'zzprobe', '探针', 999)`,
    );
    database.exec(reference);
    expectRejected(`DELETE FROM word_categories WHERE game = '${game}' AND id = 'zzprobe'`);
  });

  it('a fibking pack points at an existing search query or none', () => {
    const [search] = column('SELECT id FROM fib_word_searches ORDER BY id LIMIT 1');
    const [category] = column(
      'SELECT category FROM fib_word_searches WHERE id = ?',
      String(search),
    );
    database.exec(
      `INSERT INTO fib_word_supply_months (id, requests_reserved, published_count)
       VALUES ('2026-12', 0, 0) ON CONFLICT (id) DO NOTHING`,
    );
    const pack = database.prepare(`INSERT INTO fib_word_packs
      (id, month_id, request_token, category, status, created_at, search_index, search_selected_at)
      VALUES (?, '2026-12', ?, ?, 'reserved', 'now', ?, ?)`);
    expect(() =>
      pack.run('with-search', 't1', String(category), Number(search), 'now'),
    ).not.toThrow();
    expect(() => pack.run('without-search', 't2', String(category), null, null)).not.toThrow();
    expect(() => pack.run('missing-search', 't3', String(category), 999_999, 'now')).toThrow(
      /FOREIGN KEY constraint failed/,
    );
    expectRejected(`DELETE FROM fib_word_searches WHERE id = ${Number(search)}`);
  });

  describe('key shapes: the 0095 CHECKs accept exactly what catalogIds.ts accepts', () => {
    const CHECK_FAILED = /CHECK constraint failed/;

    /** True when the row is stored; the row is removed again so probes never collide. */
    function stored(insert: () => void, remove: () => void): boolean {
      try {
        insert();
      } catch (error) {
        if (error instanceof Error && CHECK_FAILED.test(error.message)) return false;
        throw error;
      }
      remove();
      return true;
    }

    let insertGame: StatementSync;
    let deleteGame: StatementSync;
    let insertCategory: StatementSync;
    let deleteCategories: StatementSync;

    // A probe word game of its own, so no probe name meets a shipped name's UNIQUE (game, name).
    beforeEach(() => {
      database.exec(`
        INSERT INTO game_types (id, sort_order) VALUES ('zzprobe', 999);
        INSERT INTO word_games (game) VALUES ('zzprobe');
      `);
      insertGame = database.prepare('INSERT INTO game_types (id, sort_order) VALUES (?, 1000)');
      deleteGame = database.prepare('DELETE FROM game_types WHERE sort_order = 1000');
      insertCategory = database.prepare(
        "INSERT INTO word_categories (game, id, name, sort_order) VALUES ('zzprobe', ?, ?, 0)",
      );
      deleteCategories = database.prepare("DELETE FROM word_categories WHERE game = 'zzprobe'");
    });

    function gameIdStored(id: string): boolean {
      return stored(
        () => insertGame.run(id),
        () => deleteGame.run(),
      );
    }

    function categoryStored(id: string, name: string): boolean {
      return stored(
        () => insertCategory.run(id, name),
        () => deleteCategories.run(),
      );
    }

    // Every BMP code point except lone surrogates: they are not text, and what reaches the CHECK
    // depends on the driver (node:sqlite substitutes U+FFFD); the code rule rejects them (below).
    const BMP = Array.from({ length: 0x10000 }, (_, codePoint) => codePoint)
      .filter((codePoint) => codePoint < 0xd800 || codePoint > 0xdfff)
      .map((codePoint) => String.fromCharCode(codePoint));
    const ASTRAL = ['\u{1F600}', '\u{20000}'];
    // ~130k-260k real inserts per sweep: seconds, not the default 5 s budget on a loaded runner.
    const SWEEP_TIMEOUT_MS = 60_000;

    it('a lone surrogate is rejected by the code rule because it does not round-trip', () => {
      const readName = database.prepare(
        "SELECT name FROM word_categories WHERE game = 'zzprobe' AND id = 'probe'",
      );
      for (const name of ['\ud800', '名\udfff', '\udc00名']) {
        expect(isWellFormedCatalogName(name)).toBe(false);
        insertCategory.run('probe', name);
        const row = readName.get();
        expect(row).toBeDefined();
        expect(row).not.toEqual({ name });
        deleteCategories.run();
      }
      for (const name of ['\u{1F600}名', '\u{20000}']) {
        expect(isWellFormedCatalogName(name)).toBe(true);
        insertCategory.run('probe', name);
        expect(readName.get()).toEqual({ name });
        deleteCategories.run();
      }
    });

    it('every shipped game id and seeded category satisfies the code rule', () => {
      expect(GAME_TYPES.filter((id) => !isWellFormedGameId(id))).toEqual([]);
      const categories = database
        .prepare('SELECT id, name FROM word_categories')
        .all()
        .map((row) => ({ id: String(row.id), name: String(row.name) }));
      expect(categories.length).toBeGreaterThan(0);
      expect(
        categories.filter(
          (entry) => !isWellFormedWordCategoryId(entry.id) || !isWellFormedCatalogName(entry.name),
        ),
      ).toEqual([]);
    });

    it(
      'game ids: one character at the head, inside or at the end, and the length bounds',
      () => {
        database.exec('BEGIN');
        const disagreements: string[] = [];
        for (const character of [...BMP, ...ASTRAL]) {
          for (const id of [`${character}ab`, `a${character}b`, `ab${character}`]) {
            if (gameIdStored(id) !== isWellFormedGameId(id)) disagreements.push(JSON.stringify(id));
          }
        }
        for (const id of [
          '',
          'a',
          'ab',
          `a${'b'.repeat(31)}`,
          `a${'b'.repeat(32)}`,
          'a\u0000b',
          'ab\u0000cd',
          'ab\u0000!!',
        ]) {
          if (gameIdStored(id) !== isWellFormedGameId(id)) disagreements.push(JSON.stringify(id));
        }
        database.exec('ROLLBACK');
        expect(disagreements).toEqual([]);
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      'category ids: one character at the head, inside or at the end, and the length bounds',
      () => {
        database.exec('BEGIN');
        const disagreements: string[] = [];
        for (const character of [...BMP, ...ASTRAL]) {
          for (const id of [`${character}ab`, `a${character}b`, `ab${character}`]) {
            if (categoryStored(id, '探针') !== isWellFormedWordCategoryId(id)) {
              disagreements.push(JSON.stringify(id));
            }
          }
        }
        for (const id of [
          '',
          'a',
          'aB',
          `a${'b'.repeat(39)}`,
          `a${'b'.repeat(40)}`,
          'a\u0000b',
          'ab\u0000cd',
          'ab\u0000!!',
        ]) {
          if (categoryStored(id, '探针') !== isWellFormedWordCategoryId(id)) {
            disagreements.push(JSON.stringify(id));
          }
        }
        database.exec('ROLLBACK');
        expect(disagreements).toEqual([]);
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      'category names: one character alone, leading, trailing or inside',
      () => {
        database.exec('BEGIN');
        const disagreements: string[] = [];
        for (const character of [...BMP, ...ASTRAL]) {
          for (const name of [character, `${character}名`, `名${character}`, `名${character}字`]) {
            if (categoryStored('probe', name) !== isWellFormedCatalogName(name)) {
              disagreements.push(JSON.stringify(name));
            }
          }
        }
        if (categoryStored('probe', '') !== isWellFormedCatalogName('')) disagreements.push('""');
        database.exec('ROLLBACK');
        expect(disagreements).toEqual([]);
      },
      SWEEP_TIMEOUT_MS,
    );

    it('stores keys only as text', () => {
      expect(() =>
        database.exec("INSERT INTO game_types (id, sort_order) VALUES (CAST('ab' AS BLOB), 1000)"),
      ).toThrow(CHECK_FAILED);
      expect(() =>
        database.exec(
          "INSERT INTO word_categories (game, id, name, sort_order) VALUES ('zzprobe', CAST('ab' AS BLOB), '探针', 0)",
        ),
      ).toThrow(CHECK_FAILED);
      expect(() =>
        database.exec(
          "INSERT INTO word_categories (game, id, name, sort_order) VALUES ('zzprobe', 'ab', CAST('探针' AS BLOB), 0)",
        ),
      ).toThrow(CHECK_FAILED);
    });
  });
});
