/** GET /api/games/undercover/inventory/categories lists every category with its availability.
 * Categories come from `word_categories` in their admin order; member counts come from the
 * trigger-maintained draw index (one partition per category row, created and removed by the
 * category triggers) instead of scanning the word table.
 * Unavailable categories are listed too, so a room can still name a category it was
 * configured with after its pairs fell below the minimum.
 * @throws 500 when the categories or the index cannot be read or hold invalid rows.
 */
import { UNDERCOVER_CATEGORY_MIN_ACTIVE_PAIRS } from '@game-judge/game-engine/games/undercover/public';
import {
  wordCategoryIdSchema,
  wordCategoryNameSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { Hono } from 'hono';
import { z } from 'zod';

import type { AppEnv } from '../../env';
import { WORD_DRAW_ALL_PARTITION } from '../../platform/wordSupply/wordDraw';
import { decodeDrawMembers } from '../../platform/wordSupply/wordDrawSets';

const categoryRowSchema = z.strictObject({
  id: wordCategoryIdSchema,
  name: wordCategoryNameSchema,
  members: z.string(),
});

export const undercoverInventoryRoutes = new Hono<AppEnv>();

undercoverInventoryRoutes.get('/categories', async (context) => {
  const db = context.env.DB;
  const [categories, all] = await db.batch([
    db.prepare(
      `SELECT category.id, category.name, draw.members
       FROM word_categories AS category
       JOIN word_draw_index AS draw
         ON draw.pool = 'undercover' AND draw.partition_key = category.id
       WHERE category.game = 'undercover'
       ORDER BY category.sort_order`,
    ),
    db
      .prepare(
        "SELECT members FROM word_draw_index WHERE pool = 'undercover' AND partition_key = ?",
      )
      .bind(WORD_DRAW_ALL_PARTITION),
  ]);
  if (categories === undefined || all === undefined)
    throw new Error('[FAIL-FAST] Undercover inventory reads missing');
  const allRow = z.tuple([z.strictObject({ members: z.string() })]).parse(all.results)[0];
  return context.json({
    categories: z
      .array(categoryRowSchema)
      .parse(categories.results)
      .map(({ id, name, members }) => ({
        id,
        name,
        available: decodeDrawMembers(members).length >= UNDERCOVER_CATEGORY_MIN_ACTIVE_PAIRS,
      })),
    hasAnyWords: decodeDrawMembers(allRow.members).length > 0,
  });
});
