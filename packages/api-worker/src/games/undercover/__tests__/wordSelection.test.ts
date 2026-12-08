/** Real D1 allocation contracts for Undercover snapshots and per-account deduplication. */

import type { WordCategoryId } from '@game-judge/game-engine/product/wordSupply';
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { readWordCategoryIds, seedWordCategory } from '../../../../test/wordCategories';
import { deleteWordCategory, listWordCategories } from '../../../platform/wordSupply/categories';
import { undercoverInventoryRoutes } from '../routes';
import {
  getOrCreateUndercoverWordSelection,
  type SelectUndercoverWordInput,
  UndercoverWordInventoryExhaustedError,
} from '../wordSelection';

const PLAYER = 'undercover-player-1';

/** Seeded categories of the replayed database; `primary` holds the base pair, the others start
 * empty in every test. */
let categoryIds: readonly WordCategoryId[];
let primary: WordCategoryId;
let secondary: WordCategoryId;
let tertiary: WordCategoryId;
let quaternary: WordCategoryId;
const OTHER_PLAYER = 'undercover-player-2';

function input(
  roundId = 'round-1',
  shouldAllowRepeated = false,
  participantUserIds: readonly string[] = [PLAYER],
  db: D1Database = env.DB,
): SelectUndercoverWordInput {
  return {
    db,
    participantUserIds,
    roomIdentity: {
      roomId: 'undercover-room',
      roomCode: '9876',
      creationId: 'undercover-creation',
    },
    effect: {
      type: 'undercover.word.select',
      payload: { roundId, category: primary, avoidWordPairIds: [], shouldAllowRepeated },
    },
  };
}

beforeEach(async () => {
  categoryIds = await readWordCategoryIds('undercover');
  const [first, second, third, fourth] = categoryIds;
  if (third === undefined || fourth === undefined)
    throw new Error('Test database has fewer than four undercover categories');
  [primary, secondary, tertiary, quaternary] = [first, second, third, fourth];
  await env.DB.prepare("DELETE FROM rooms WHERE id = 'undercover-room'").run();
  await env.DB.prepare('DELETE FROM undercover_word_pairs').run();
  await env.DB.prepare("DELETE FROM users WHERE id LIKE 'undercover-player-%'").run();
  await env.DB.prepare('INSERT INTO users (id) VALUES (?), (?)').bind(PLAYER, OTHER_PLAYER).run();
  await env.DB.prepare(
    `INSERT INTO rooms (id, code, game_type, host_user_id, creation_id, config_json, status, created_at, updated_at)
    VALUES ('undercover-room', '9876', 'undercover', 'host', 'undercover-creation', '{}', 'active', '2026-09-21', '2026-09-21')`,
  ).run();
  await env.DB.prepare(
    `INSERT INTO undercover_word_pairs (id, word_a, word_b, category, status, created_at, reviewed_at, review_json)
    VALUES ('pair-1', 'Milk', 'Soy milk', ?, 'active', '2026-09-21', '2026-09-21', '{}')`,
  )
    .bind(primary)
    .run();
});

describe('Undercover word selection', () => {
  it('indexes a new pair of every category in its own partition and draws a category created in D1', async () => {
    const created = await seedWordCategory('undercover');
    const newCategories = [...categoryIds.filter((category) => category !== primary), created.id];
    await env.DB.batch(
      newCategories.map((category, index) =>
        env.DB.prepare(
          `INSERT INTO undercover_word_pairs
           (id, word_a, word_b, category, status, created_at, reviewed_at, review_json)
           VALUES (?, ?, ?, ?, 'active', '2026-09-21', '2026-09-21', '{}')`,
        ).bind(`new-${category}`, `A${index}`, `B${index}`, category),
      ),
    );
    const indexed = await env.DB.prepare(
      `SELECT p.category, i.members, p.draw_ordinal FROM undercover_word_pairs p
       JOIN word_draw_index i ON i.pool = 'undercover' AND i.partition_key = p.category
       WHERE p.id LIKE 'new-%'`,
    ).all<{ category: string; members: string; draw_ordinal: number }>();
    expect(indexed.results).toHaveLength(newCategories.length);
    for (const row of indexed.results) expect(row.members).toBe(`,${row.draw_ordinal},`);
    expect((await env.DB.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
    const createdSelection = await getOrCreateUndercoverWordSelection({
      ...input('created-round'),
      effect: {
        type: 'undercover.word.select',
        payload: {
          roundId: 'created-round',
          category: created.id,
          avoidWordPairIds: [],
          shouldAllowRepeated: false,
        },
      },
    });
    expect(createdSelection).toMatchObject({ category: created.id, categoryName: created.name });
  });

  it('reports a category deleted after the room was configured as an empty inventory and logs it', async () => {
    const deleted = await seedWordCategory('undercover');
    await deleteWordCategory(env.DB, 'undercover', deleted.id);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const request = input('deleted-round');
    await expect(
      getOrCreateUndercoverWordSelection({
        ...request,
        effect: { ...request.effect, payload: { ...request.effect.payload, category: deleted.id } },
      }),
    ).rejects.toMatchObject({ failureCode: 'inventoryEmpty' });
    const logged = warn.mock.calls.map(([line]) => String(line));
    expect(logged).toContainEqual(expect.stringContaining('configured category no longer exists'));
    expect(logged).toContainEqual(expect.stringContaining(`"categoryId":"${deleted.id}"`));
    expect(logged).toContainEqual(expect.stringContaining('"roomId":"undercover-room"'));
    warn.mockRestore();
  });

  it('lists every D1 category in admin order and marks a category available at eight pairs', async () => {
    const categories = await listWordCategories(env.DB, 'undercover');
    const expectInventory = async (available: readonly string[], hasAnyWords: boolean) => {
      const response = await undercoverInventoryRoutes.request('/categories', {}, env);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        categories: categories.map(({ id, name }) => ({
          id,
          name,
          available: available.includes(id),
        })),
        hasAnyWords,
      });
    };
    await expectInventory([], true);
    await env.DB.batch(
      Array.from({ length: 7 }, (_, index) =>
        env.DB.prepare(
          `INSERT INTO undercover_word_pairs (id, word_a, word_b, category, status, created_at, reviewed_at, review_json)
         VALUES (?, ?, ?, ?, 'active', '2026-09-21', '2026-09-21', '{}')`,
        ).bind(`extra-${index}`, `A${index}`, `B${index}`, primary),
      ),
    );
    await expectInventory([primary], true);
    await env.DB.prepare("UPDATE undercover_word_pairs SET status = 'disabled'").run();
    await expectInventory([], false);
  });

  it('reads category availability from the draw index partitions at a fixed row budget', async () => {
    const insertPairs = (category: string, status: string, count: number, prefix: string) =>
      env.DB.batch(
        Array.from({ length: count }, (_, index) =>
          env.DB.prepare(
            `INSERT INTO undercover_word_pairs (id, word_a, word_b, category, status, created_at, reviewed_at, review_json)
           VALUES (?, ?, ?, ?, ?, '2026-09-21', '2026-09-21', '{}')`,
          ).bind(
            `${prefix}-${index}`,
            `${prefix}A${index}`,
            `${prefix}B${index}`,
            category,
            status,
          ),
        ),
      );
    // primary: 1 seeded + 7 active = 8 (threshold); secondary: 7 active + 5 disabled stays
    // below it.
    await insertPairs(primary, 'active', 7, 'primary');
    await insertPairs(secondary, 'active', 7, 'secondary');
    await insertPairs(secondary, 'disabled', 5, 'secondary-off');
    await insertPairs(tertiary, 'active', 60, 'tertiary');
    const partitions = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM word_draw_index WHERE pool = 'undercover'",
    ).first<{ count: number }>();
    if (partitions === null) throw new Error('Undercover draw index partitions are missing');
    expect(partitions.count).toBe(categoryIds.length + 1);

    const counting = createRowCountingDb(env.DB);
    const response = await undercoverInventoryRoutes.request(
      '/categories',
      {},
      {
        ...env,
        DB: counting.db,
      },
    );
    const inventory = z
      .strictObject({
        categories: z.array(
          z.strictObject({ id: z.string(), name: z.string(), available: z.boolean() }),
        ),
        hasAnyWords: z.boolean(),
      })
      .parse(await response.json());
    expect(inventory.categories.filter(({ available }) => available).map(({ id }) => id)).toEqual([
      primary,
      tertiary,
    ]);
    expect(inventory.hasAnyWords).toBe(true);
    // Every category row plus its partition, plus the 'all' partition; independent of how many
    // pairs exist.
    expect(counting.counts.rowsWritten).toBe(0);
    expect(counting.counts.rowsRead).toBeLessThanOrEqual(2 * categoryIds.length + 1);
  });

  it('replays a round snapshot even after its source changes and retires', async () => {
    const first = await getOrCreateUndercoverWordSelection(input());
    await env.DB.prepare(
      "UPDATE undercover_word_pairs SET status = 'disabled', word_b = 'Tea' WHERE id = 'pair-1'",
    ).run();
    expect(await getOrCreateUndercoverWordSelection(input())).toEqual(first);
    await expect(getOrCreateUndercoverWordSelection(input('round-2'))).rejects.toThrow(
      'inventory exhausted',
    );
  });

  it('deduplicates allocated pairs before engine completion and only repeats explicitly', async () => {
    const first = await getOrCreateUndercoverWordSelection(input());
    await expect(getOrCreateUndercoverWordSelection(input('round-2'))).rejects.toMatchObject({
      failureCode: 'inventoryExhausted',
    });
    expect(await getOrCreateUndercoverWordSelection(input('round-3', true))).toEqual(first);
  });

  it('keeps concurrent replay at one allocation and rejects changed request identity', async () => {
    const selections = await Promise.all([
      getOrCreateUndercoverWordSelection(input()),
      getOrCreateUndercoverWordSelection(input()),
    ]);
    expect(selections[0]).toEqual(selections[1]);
    expect(
      await env.DB.prepare(
        'SELECT COUNT(*) AS count FROM undercover_round_word_selections',
      ).first(),
    ).toEqual({ count: 1 });
    await expect(getOrCreateUndercoverWordSelection(input('round-1', true))).rejects.toThrow(
      'identity conflict',
    );
  });

  it('respects category and explicit avoided pairs', async () => {
    const request = input();
    await expect(
      getOrCreateUndercoverWordSelection({
        ...request,
        effect: { ...request.effect, payload: { ...request.effect.payload, category: secondary } },
      }),
    ).rejects.toMatchObject({ failureCode: 'inventoryEmpty' });
    await expect(
      getOrCreateUndercoverWordSelection({
        ...request,
        effect: {
          ...request.effect,
          payload: { ...request.effect.payload, avoidWordPairIds: ['pair-1'] },
        },
      }),
    ).rejects.toThrow('inventory exhausted');
  });

  it('never deals a pair a participant has seen, whichever room they saw it in', async () => {
    await env.DB.prepare(
      `INSERT INTO undercover_word_pairs (id, word_a, word_b, category, status, created_at, reviewed_at, review_json)
      VALUES ('pair-2', 'Coffee', 'Tea', ?, 'active', '2026-09-21', '2026-09-21', '{}')`,
    )
      .bind(primary)
      .run();
    const alone = await getOrCreateUndercoverWordSelection(input('round-1', false, [PLAYER]));
    const together = await getOrCreateUndercoverWordSelection(
      input('round-2', false, [PLAYER, OTHER_PLAYER]),
    );
    expect(together.id).not.toBe(alone.id);
    // The other account never saw the first pair, so it is still theirs to play.
    const other = await getOrCreateUndercoverWordSelection(input('round-3', false, [OTHER_PLAYER]));
    expect(other.id).toBe(alone.id);
    await expect(
      getOrCreateUndercoverWordSelection(input('round-4', false, [OTHER_PLAYER])),
    ).rejects.toMatchObject({ failureCode: 'inventoryExhausted' });
  });

  it('draws across every category for the all category', async () => {
    await env.DB.prepare(
      `INSERT INTO undercover_word_pairs (id, word_a, word_b, category, status, created_at, reviewed_at, review_json)
      VALUES ('pair-other', 'Bus', 'Train', ?, 'active', '2026-09-21', '2026-09-21', '{}')`,
    )
      .bind(quaternary)
      .run();
    const request = input();
    const drawn = new Set<string>();
    for (const roundId of ['all-1', 'all-2']) {
      const pair = await getOrCreateUndercoverWordSelection({
        ...request,
        effect: {
          ...request.effect,
          payload: { ...request.effect.payload, roundId, category: 'all' },
        },
      });
      drawn.add(pair.id);
    }
    expect([...drawn].sort()).toEqual(['pair-1', 'pair-other']);
  });
});

describe('Undercover word selection row budget', () => {
  const PARTICIPANTS = Array.from({ length: 6 }, (_, index) => `undercover-player-budget-${index}`);

  beforeEach(async () => {
    await env.DB.prepare(
      `INSERT INTO users (id) VALUES ${PARTICIPANTS.map(() => '(?)').join(', ')}`,
    )
      .bind(...PARTICIPANTS)
      .run();
  });

  /** Replace the pool with `size` primary-category pairs whose ids are `budget-1` … `budget-<size>`. */
  async function seedPairs(size: number): Promise<void> {
    // Selections reference their pair (ON DELETE RESTRICT), so they go first.
    await env.DB.prepare('DELETE FROM undercover_round_word_selections').run();
    await env.DB.prepare('DELETE FROM undercover_word_pairs').run();
    await env.DB.prepare(
      `WITH RECURSIVE counter(position) AS (
         SELECT 1 UNION ALL SELECT position + 1 FROM counter WHERE position < ?)
       INSERT INTO undercover_word_pairs (id, word_a, word_b, category, status, created_at, reviewed_at, review_json)
       SELECT 'budget-' || position, 'A' || position, 'B' || position, ?, 'active',
         '2026-09-21', '2026-09-21', '{}' FROM counter`,
    )
      .bind(size, primary)
      .run();
  }

  /** Give every participant a seen record covering all but the newest `unseenCount` pairs. */
  async function markAllSeenExceptNewest(unseenCount: number): Promise<void> {
    await env.DB.prepare('DELETE FROM word_seen').run();
    await env.DB.prepare(
      `INSERT INTO word_seen (user_id, pool, seen)
       SELECT account.id, 'undercover',
         ',' || (SELECT MIN(draw_ordinal) FROM undercover_word_pairs) || '-'
             || (SELECT MAX(draw_ordinal) - CAST(? AS INTEGER) FROM undercover_word_pairs) || ','
       FROM users AS account WHERE account.id LIKE 'undercover-player-budget-%'`,
    )
      .bind(unseenCount)
      .run();
  }

  async function measure(
    roundId: string,
    avoidWordPairIds: readonly string[] = [],
  ): Promise<{ rowsRead: number; rowsWritten: number; failureCode: string | null }> {
    const counting = createRowCountingDb(env.DB);
    const request = input(roundId, false, PARTICIPANTS, counting.db);
    let failureCode: string | null = null;
    try {
      await getOrCreateUndercoverWordSelection({
        ...request,
        effect: {
          ...request.effect,
          payload: { ...request.effect.payload, avoidWordPairIds: [...avoidWordPairIds] },
        },
      });
    } catch (error) {
      if (!(error instanceof UndercoverWordInventoryExhaustedError)) throw error;
      failureCode = error.failureCode;
    }
    return { ...counting.counts, failureCode };
  }

  it('reads the same handful of rows for a small fresh pool and a large nearly exhausted one', async () => {
    // Each measurement follows a warm-up round, so every participant already has a seen record.
    await seedPairs(30);
    await measure('budget-fresh-warm-up');
    const fresh = await measure('budget-fresh');

    await seedPairs(600);
    await markAllSeenExceptNewest(2);
    await measure('budget-nearly-exhausted-warm-up');
    const nearlyExhausted = await measure('budget-nearly-exhausted');

    expect(fresh.failureCode).toBeNull();
    expect(nearlyExhausted).toEqual(fresh);
    // Independent of pool size and seen share: a few rows per participant plus a constant.
    expect(fresh.rowsRead).toBeLessThanOrEqual(8 * PARTICIPANTS.length + 16);
    expect(fresh.rowsWritten).toBeLessThanOrEqual(PARTICIPANTS.length + 4);
  });

  it('reads the same handful of rows when every unseen pair is rejected and the draw ends exhausted', async () => {
    // Three unseen pairs, all avoided: the draw looks up one candidate, then two
    // at once, then gives up. Multi-candidate lookups must not scan the pool.
    const measureExhausted = async (size: number) => {
      await seedPairs(size);
      await markAllSeenExceptNewest(3);
      const avoided = [size - 2, size - 1, size].map((position) => `budget-${position}`);
      return measure(`budget-rejected-${size}`, avoided);
    };
    const small = await measureExhausted(30);
    const large = await measureExhausted(600);

    expect(small.failureCode).toBe('inventoryExhausted');
    expect(large).toEqual(small);
    expect(small.rowsRead).toBeLessThanOrEqual(4 * PARTICIPANTS.length + 16);
    expect(small.rowsWritten).toBe(0);
  });
});
