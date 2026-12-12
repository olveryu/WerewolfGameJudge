/**
 * Admin word-category management client (`/admin/words/:game/categories…`). Categories are D1
 * rows; the Worker owns ids (generated on create), order, merges and deletes, and answers a
 * refusal with the shared admin error body whose `reason` names it (see `wordCategoryRoutes`).
 */
import {
  type GameWordGame,
  wordCategoryIdSchema,
  wordCategoryNameSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { z } from 'zod';

import { adminFetch } from './adminApi';

const countSchema = z.int().nonnegative();
const searchSchema = z.strictObject({ id: countSchema, query: z.string().min(1) });
const categorySchema = z.strictObject({ id: wordCategoryIdSchema, name: wordCategoryNameSchema });

const summarySchema = z.strictObject({
  id: wordCategoryIdSchema,
  name: wordCategoryNameSchema,
  sortOrder: countSchema,
  isAdult: z.boolean(),
  activeWords: countSchema,
  totalWords: countSchema,
  packs: countSchema,
  submissions: countSchema,
  searches: z.array(searchSchema).nullable(),
});
export type AdminWordCategory = z.infer<typeof summarySchema>;

const changesSchema = z.strictObject({
  words: countSchema,
  packs: countSchema,
  submissions: countSchema,
  searches: countSchema,
});
export type WordCategoryChanges = z.infer<typeof changesSchema>;

const listSchema = z.strictObject({ categories: z.array(summarySchema) });
const categoryResponseSchema = z.strictObject({ category: categorySchema });
const changesResponseSchema = z.strictObject({ changes: changesSchema });
const successSchema = z.strictObject({ success: z.literal(true) });
const searchResponseSchema = z.strictObject({ search: searchSchema });
const audienceResponseSchema = z.strictObject({
  category: z.strictObject({ id: wordCategoryIdSchema, isAdult: z.boolean() }),
});

const base = (game: GameWordGame) => `/admin/words/${game}/categories`;

export function fetchWordCategories(game: GameWordGame, signal?: AbortSignal) {
  return adminFetch(base(game), (value) => listSchema.parse(value).categories, undefined, signal);
}

export function createWordCategory(game: GameWordGame, name: string) {
  return adminFetch(
    base(game),
    (value) => categoryResponseSchema.parse(value).category,
    undefined,
    undefined,
    { name },
  );
}

export function renameWordCategory(game: GameWordGame, id: string, name: string) {
  return adminFetch(
    `${base(game)}/${id}`,
    (value) => categoryResponseSchema.parse(value).category,
    undefined,
    undefined,
    { name },
    'PATCH',
  );
}

/** Marks a category adult (drawn only in rooms with 成人内容 on) or not; the Worker audits it. */
export function setWordCategoryAudience(game: GameWordGame, id: string, isAdult: boolean) {
  return adminFetch(
    `${base(game)}/${id}/audience`,
    (value) => audienceResponseSchema.parse(value).category,
    undefined,
    undefined,
    { isAdult },
    'PATCH',
  );
}

export function reorderWordCategories(game: GameWordGame, ids: readonly string[]) {
  return adminFetch(
    `${base(game)}/order`,
    (value) => successSchema.parse(value),
    undefined,
    undefined,
    { ids },
    'PUT',
  );
}

export function moveWordsToCategory(game: GameWordGame, wordIds: readonly string[], to: string) {
  return adminFetch(
    `${base(game)}/move-words`,
    (value) => changesResponseSchema.parse(value).changes,
    undefined,
    undefined,
    { wordIds, to },
  );
}

export function mergeWordCategory(game: GameWordGame, id: string, to: string) {
  return adminFetch(
    `${base(game)}/${id}/merge`,
    (value) => changesResponseSchema.parse(value).changes,
    undefined,
    undefined,
    { to },
  );
}

export function deleteWordCategory(game: GameWordGame, id: string) {
  return adminFetch(
    `${base(game)}/${id}`,
    (value) => successSchema.parse(value),
    undefined,
    undefined,
    undefined,
    'DELETE',
  );
}

export function addFibWordSearch(id: string, query: string) {
  return adminFetch(
    `${base('fibking')}/${id}/searches`,
    (value) => searchResponseSchema.parse(value).search,
    undefined,
    undefined,
    { query },
  );
}

/** A category is referenced while anything still points at it; only empty ones can be deleted. */
export function categoryReferenceCount(category: AdminWordCategory): number {
  return (
    category.totalWords + category.packs + category.submissions + (category.searches?.length ?? 0)
  );
}
