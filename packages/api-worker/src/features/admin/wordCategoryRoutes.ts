/**
 * Admin word-category management, mounted under authenticated /admin/words.
 * Categories are D1 rows (`word_categories`); every operation runs through
 * `platform/wordSupply/categories`, which logs and audits it.
 *
 * Request input (game, path id, body) is parsed here, at the boundary: a malformed request is a
 * 400. Anything that fails to parse further in (D1 rows, stored submission JSON) is corrupt
 * internal data and surfaces as the app-level 500, logged with the request context.
 *
 * A request that cannot apply as asked is a 400; one that conflicts with the current state of the
 * library, and would apply unchanged once that state changes, is a 409 (RFC 9110 §15.5.10).
 *
 * @throws 400 VALIDATION_ERROR / INVALID_GAME (request shape), CATEGORY_ORDER_INVALID,
 *   CATEGORY_MERGE_INTO_SELF, CATEGORY_WORDS_NOT_FOUND, CATEGORY_PACKS_NOT_FOUND
 * @throws 404 CATEGORY_NOT_FOUND
 * @throws 409 CATEGORY_NAME_TAKEN, CATEGORY_IN_USE (from the D1 UNIQUE / FOREIGN KEY constraints;
 *   the category list carries the reference counts), CATEGORY_SUBMISSIONS_REVIEWING (from the
 *   0100 review trigger; retry once the review ends)
 */
import {
  WORD_CATEGORY_MOVE_LIMIT,
  wordCategoryIdSchema,
  wordCategoryNameSchema,
} from '@game-judge/game-engine/product/wordSupply';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';

import type { AppEnv } from '../../env';
import { jsonBody } from '../../platform/http/jsonBody';
import { createLogger } from '../../platform/observability/logger';
import {
  addFibWordSearch,
  createWordCategory,
  deleteWordCategory,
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
} from '../../platform/wordSupply/categories';
import { gameWordGameSchema } from './gameWords';

const nameBodySchema = z.strictObject({ name: z.string().trim().pipe(wordCategoryNameSchema) });
const orderBodySchema = z.strictObject({ ids: z.array(wordCategoryIdSchema).min(1) });
const moveBodySchema = z.strictObject({
  wordIds: z.array(z.string().min(1)).min(1).max(WORD_CATEGORY_MOVE_LIMIT),
  to: wordCategoryIdSchema,
});
const movePacksBodySchema = z.strictObject({
  packIds: z.array(z.string().min(1)).min(1).max(WORD_CATEGORY_MOVE_LIMIT),
  to: wordCategoryIdSchema,
});
const mergeBodySchema = z.strictObject({ to: wordCategoryIdSchema });
const audienceBodySchema = z.strictObject({ isAdult: z.boolean() });
const searchBodySchema = z.strictObject({ query: z.string().trim().min(1) });

const log = createLogger('admin-word-category');

function parseGame(raw: string) {
  const game = gameWordGameSchema.safeParse(raw);
  if (!game.success) throw new HTTPException(400, { message: 'INVALID_GAME' });
  return game.data;
}

/** The `:id` path segment; a malformed one is the caller's 400, logged with what was sent. */
function parseCategoryId(context: Context<AppEnv>) {
  const raw = context.req.param('id');
  const id = wordCategoryIdSchema.safeParse(raw);
  if (!id.success) {
    log.warn('category request refused', {
      method: context.req.method,
      path: context.req.path,
      reason: 'VALIDATION_ERROR',
      error: `malformed category id "${raw ?? ''}"`,
    });
    throw new HTTPException(400, { message: 'VALIDATION_ERROR' });
  }
  return id.data;
}

export const wordCategoryRoutes = new Hono<AppEnv>();

interface Refusal {
  readonly status: 400 | 404 | 409;
  /** The `reason` the admin client branches on. */
  readonly reason: string;
}

/** Request refusals by kind: 400 when the request cannot apply, 409 when the state refuses it. */
const REQUEST_REFUSALS = {
  orderNotPermutation: { status: 400, reason: 'CATEGORY_ORDER_INVALID' },
  mergeIntoSelf: { status: 400, reason: 'CATEGORY_MERGE_INTO_SELF' },
  wordsNotFound: { status: 400, reason: 'CATEGORY_WORDS_NOT_FOUND' },
  submissionsReviewing: { status: 409, reason: 'CATEGORY_SUBMISSIONS_REVIEWING' },
  packsNotFound: { status: 400, reason: 'CATEGORY_PACKS_NOT_FOUND' },
} as const satisfies Record<WordCategoryRequestError['reason'], Refusal>;

function refusal(error: Error): Refusal | null {
  if (error instanceof WordCategoryNotFoundError)
    return { status: 404, reason: 'CATEGORY_NOT_FOUND' };
  if (error instanceof WordCategoryNameTakenError)
    return { status: 409, reason: 'CATEGORY_NAME_TAKEN' };
  if (error instanceof WordCategoryInUseError) return { status: 409, reason: 'CATEGORY_IN_USE' };
  if (error instanceof WordCategoryRequestError) return REQUEST_REFUSALS[error.reason];
  return null;
}

// Refusals answer with the shared admin error body; the message (which ids, which counts) goes
// to the log. Everything else is the app-level handler's: HTTPException mapping, or a 500 that
// is logged here with the request context first.
wordCategoryRoutes.onError((error, context) => {
  if (error instanceof HTTPException) throw error;
  const refused = refusal(error);
  if (refused === null) {
    log.error('category request failed', {
      method: context.req.method,
      path: context.req.path,
      errorName: error.name,
      error: error.message,
    });
    throw error;
  }
  log.warn('category request refused', {
    method: context.req.method,
    path: context.req.path,
    reason: refused.reason,
    error: error.message,
    ...(error.cause instanceof Error ? { cause: error.cause.message } : {}),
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
    parseCategoryId(context),
    context.req.valid('json').name,
  );
  return context.json({ category });
});

wordCategoryRoutes.patch(
  '/:game/categories/:id/audience',
  jsonBody(audienceBodySchema),
  async (context) => {
    const game = parseGame(context.req.param('game'));
    const category = await setWordCategoryAudience(
      context.env.DB,
      game,
      parseCategoryId(context),
      context.req.valid('json').isAdult,
    );
    return context.json({ category });
  },
);

wordCategoryRoutes.post(
  '/:game/categories/:id/merge',
  jsonBody(mergeBodySchema),
  async (context) => {
    const game = parseGame(context.req.param('game'));
    const changes = await mergeWordCategory(
      context.env.DB,
      game,
      parseCategoryId(context),
      context.req.valid('json').to,
    );
    return context.json({ changes });
  },
);

// Per-pack moves are for one-off cleanups such as splitting a category whose history has to be
// sorted by topic; day-to-day the admin UI moves words, and packs stay with the run that made
// them (or follow a whole-category merge), so the UI has no entry for this.
wordCategoryRoutes.post(
  '/:game/categories/:id/move-packs',
  jsonBody(movePacksBodySchema),
  async (context) => {
    const game = parseGame(context.req.param('game'));
    const { packIds, to } = context.req.valid('json');
    const changes = await movePacksToCategory(
      context.env.DB,
      game,
      parseCategoryId(context),
      packIds,
      to,
    );
    return context.json({ changes });
  },
);

wordCategoryRoutes.delete('/:game/categories/:id', async (context) => {
  const game = parseGame(context.req.param('game'));
  await deleteWordCategory(context.env.DB, game, parseCategoryId(context));
  return context.json({ success: true });
});

wordCategoryRoutes.post(
  '/fibking/categories/:id/searches',
  jsonBody(searchBodySchema),
  async (context) => {
    const search = await addFibWordSearch(
      context.env.DB,
      parseCategoryId(context),
      context.req.valid('json').query,
    );
    return context.json({ search }, 201);
  },
);
