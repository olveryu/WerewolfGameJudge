/**
 * Word categories are D1 data, so tests never borrow a production category id. The setup file
 * seeds FIXTURE_WORD_CATEGORIES into every word game after the migration chain; tests that need
 * a fresh category create it through the admin code path with `seedWordCategory`.
 */
import type {
  GameWordGame,
  WordCategory,
  WordCategoryId,
} from '@game-judge/game-engine/product/wordSupply';
import { GAME_WORD_GAMES, wordCategoryIdSchema } from '@game-judge/game-engine/product/wordSupply';
import { env } from 'cloudflare:test';

import {
  createWordCategory,
  listWordCategories,
  type WordCategoryRecord,
} from '../src/platform/wordSupply/categories';

/** Fixture categories are seeded general (not adult), the column default. */
const fixture = (id: string, name: string): WordCategoryRecord => ({
  id: wordCategoryIdSchema.parse(id),
  name,
  isAdult: false,
});

/** The primary fixture category, seeded in every word game. */
export const TEST_WORD_CATEGORY = fixture('testCategory', '测试分类');

/** A second fixture category, for category-mismatch and multi-category checks. */
export const OTHER_TEST_WORD_CATEGORY = fixture('otherTestCategory', '另一个测试分类');

/**
 * Every fixture category, seeded in every word game. SQL fixtures reference these ids
 * verbatim (`'testCategory'`, `'testCategoryC'`, ...).
 */
export const FIXTURE_WORD_CATEGORIES: readonly WordCategoryRecord[] = [
  TEST_WORD_CATEGORY,
  OTHER_TEST_WORD_CATEGORY,
  ...['C', 'D', 'E', 'F', 'G', 'H'].map((suffix) =>
    fixture(`testCategory${suffix}`, `测试分类${suffix}`),
  ),
];

/** Append the fixture categories after the migrated categories of every word game. */
export async function seedFixtureWordCategories(db: D1Database): Promise<void> {
  await db.batch(
    GAME_WORD_GAMES.flatMap((game) =>
      FIXTURE_WORD_CATEGORIES.map(({ id, name }) =>
        db
          .prepare(
            `INSERT INTO word_categories (game, id, name, sort_order)
             SELECT ?1, ?2, ?3, COALESCE(MAX(sort_order) + 1, 0) FROM word_categories WHERE game = ?1`,
          )
          .bind(game, id, name),
      ),
    ),
  );
}

let seeded = 0;

/** Create a category in the test database, exactly as the admin API does. */
export async function seedWordCategory(
  game: GameWordGame,
  name = `测试分类${++seeded}`,
): Promise<WordCategory> {
  const { id } = await createWordCategory(env.DB, game, name);
  return { id, name };
}

/** Category ids of the replayed test database, in admin order (at least two per game). */
export async function readWordCategoryIds(
  game: GameWordGame,
): Promise<readonly [WordCategoryId, WordCategoryId, ...WordCategoryId[]]> {
  const [first, second, ...rest] = (await listWordCategories(env.DB, game)).map(({ id }) => id);
  if (first === undefined || second === undefined)
    throw new Error(`Test database has fewer than two ${game} categories`);
  return [first, second, ...rest];
}
