/**
 * Admin word-category management, mounted under authenticated /admin/words.
 * Categories are D1 rows (`word_categories`); every operation runs through
 * `platform/wordSupply/categories`, which logs and audits it.
 *
 * @throws 400 VALIDATION_ERROR (body or id shape), CATEGORY_NOT_FOUND, CATEGORY_ORDER_INVALID,
 *   CATEGORY_MERGE_INTO_SELF, CATEGORY_WORDS_NOT_FOUND, CATEGORY_SUBMISSIONS_REVIEWING,
 *   CATEGORY_TOO_MANY_WORDS
 * @throws 409 CATEGORY_NAME_TAKEN, CATEGORY_IN_USE (the category list carries the reference counts)
 */
import { WORD_CATEGORY_MOVE_LIMIT } from '@game-judge/game-engine/product/wordSupply';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z, ZodError } from 'zod';

import type { AppEnv } from '../../env';
import { jsonBody } from '../../platform/http/jsonBody';
import { createLogger } from '../../platform/observability/logger';
import {
  addFibWordSearch,
  createWordCategory,
  deleteWordCategory,
  listWordCategorySummaries,
  mergeWordCategory,
  moveWordsToCategory,
  renameWordCategory,
  reorderWordCategories,
  WordCategoryInUseError,
  WordCategoryNameTakenError,
  WordCategoryNotFoundError,
  WordCategoryRequestError,
} from '../../platform/wordSupply/categories';
import { gameWordGameSchema } from './gameWords';

const nameBodySchema = z.strictObject({ name: z.string().trim().min(1) });
const orderBodySchema = z.strictObject({ ids: z.array(z.string().min(1)).min(1) });
const moveBodySchema = z.strictObject({
  wordIds: z.array(z.string().min(1)).min(1).max(WORD_CATEGORY_MOVE_LIMIT),
  to: z.string().min(1),
});
const mergeBodySchema = z.strictObject({ to: z.string().min(1) });
const searchBodySchema = z.strictObject({ query: z.string().trim().min(1) });

function parseGame(raw: string) {
  const game = gameWordGameSchema.safeParse(raw);
  if (!game.success) throw new HTTPException(400, { message: 'INVALID_GAME' });
  return game.data;
}

const log = createLogger('admin-word-category');

export const wordCategoryRoutes = new Hono<AppEnv>();

/** Request refusals by kind; each is the `reason` the admin client branches on. */
const REQUEST_REASONS = {
  orderNotPermutation: 'CATEGORY_ORDER_INVALID',
  mergeIntoSelf: 'CATEGORY_MERGE_INTO_SELF',
  wordsNotFound: 'CATEGORY_WORDS_NOT_FOUND',
  submissionsReviewing: 'CATEGORY_SUBMISSIONS_REVIEWING',
  tooManyWords: 'CATEGORY_TOO_MANY_WORDS',
} as const satisfies Record<WordCategoryRequestError['reason'], string>;

function refusal(error: Error): { readonly status: 400 | 409; readonly reason: string } | null {
  if (error instanceof WordCategoryNotFoundError)
    return { status: 400, reason: 'CATEGORY_NOT_FOUND' };
  if (error instanceof WordCategoryNameTakenError)
    return { status: 409, reason: 'CATEGORY_NAME_TAKEN' };
  if (error instanceof WordCategoryInUseError) return { status: 409, reason: 'CATEGORY_IN_USE' };
  if (error instanceof WordCategoryRequestError)
    return { status: 400, reason: REQUEST_REASONS[error.reason] };
  // Ids and names are validated where D1 is read (path ids, generated-name rules).
  if (error instanceof ZodError) return { status: 400, reason: 'VALIDATION_ERROR' };
  return null;
}

// Refusals answer with the shared admin error body; the message (which ids, which counts) goes
// to the log. Everything else is the app-level handler's: HTTPException mapping or a logged 500.
wordCategoryRoutes.onError((error, context) => {
  const refused = refusal(error);
  if (refused === null) throw error;
  log.warn('category request refused', {
    method: context.req.method,
    path: context.req.path,
    reason: refused.reason,
    error: error.message,
  });
  return context.json({ success: false, reason: refused.reason }, refused.status);
});

wordCategoryRoutes.get('/:game/categories', async (context) => {
  const game = parseGame(context.req.param('game'));
  return context.json({ categories: await listWordCategorySummaries(context.env.DB, game) });
});

wordCategoryRoutes.post('/:game/categories', jsonBody(nameBodySchema), async (context) => {
  const game = parseGame(context.req.param('game'));
  const category = await createWordCategory(context.env.DB, game, context.req.valid('json').name);
  return context.json({ category }, 201);
});

// Static segments are registered before `/:id` so they never match as an id.
wordCategoryRoutes.put('/:game/categories/order', jsonBody(orderBodySchema), async (context) => {
  const game = parseGame(context.req.param('game'));
  await reorderWordCategories(context.env.DB, game, context.req.valid('json').ids);
  return context.json({ success: true });
});

wordCategoryRoutes.post(
  '/:game/categories/move-words',
  jsonBody(moveBodySchema),
  async (context) => {
    const game = parseGame(context.req.param('game'));
    const { wordIds, to } = context.req.valid('json');
    return context.json({ changes: await moveWordsToCategory(context.env.DB, game, wordIds, to) });
  },
);

wordCategoryRoutes.patch('/:game/categories/:id', jsonBody(nameBodySchema), async (context) => {
  const game = parseGame(context.req.param('game'));
  const category = await renameWordCategory(
    context.env.DB,
    game,
    context.req.param('id'),
    context.req.valid('json').name,
  );
  return context.json({ category });
});

wordCategoryRoutes.post(
  '/:game/categories/:id/merge',
  jsonBody(mergeBodySchema),
  async (context) => {
    const game = parseGame(context.req.param('game'));
    const changes = await mergeWordCategory(
      context.env.DB,
      game,
      context.req.param('id'),
      context.req.valid('json').to,
    );
    return context.json({ changes });
  },
);

wordCategoryRoutes.delete('/:game/categories/:id', async (context) => {
  const game = parseGame(context.req.param('game'));
  await deleteWordCategory(context.env.DB, game, context.req.param('id'));
  return context.json({ success: true });
});

wordCategoryRoutes.post(
  '/fibking/categories/:id/searches',
  jsonBody(searchBodySchema),
  async (context) => {
    const search = await addFibWordSearch(
      context.env.DB,
      context.req.param('id'),
      context.req.valid('json').query,
    );
    return context.json({ search }, 201);
  },
);
