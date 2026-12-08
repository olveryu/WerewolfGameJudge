/**
 * Word categories are data: `word_categories` in D1 is the single authority for which
 * categories exist, their names and their order. Code knows only the shape of a category id
 * and name (`platform/protocol/catalogIds.ts`, projected into the D1 CHECKs), never members.
 *
 * The id is branded so a raw string cannot stand in for a category id without passing this
 * schema; whether the category exists is decided where D1 is read.
 */
import { z } from 'zod';

import {
  CATALOG_NAME_RULE,
  isWellFormedCatalogName,
  WORD_CATEGORY_ID_PATTERN,
  WORD_CATEGORY_ID_RULE,
} from '../../platform/protocol/catalogIds';

export const wordCategoryIdSchema = z
  .string()
  .regex(WORD_CATEGORY_ID_PATTERN, WORD_CATEGORY_ID_RULE)
  .brand<'WordCategoryId'>();
export type WordCategoryId = z.output<typeof wordCategoryIdSchema>;

export const wordCategoryNameSchema = z.string().refine(isWellFormedCatalogName, CATALOG_NAME_RULE);

export interface WordCategory {
  readonly id: WordCategoryId;
  readonly name: string;
}

/** Words or generation packs per admin move request; the Worker refuses larger moves. */
export const WORD_CATEGORY_MOVE_LIMIT = 200;
