/**
 * word_category_counts (migration 0107) is the single source of the admin library numbers: one row
 * per (game, category), kept exact by triggers in the same statement as every word, pack and
 * submission write. Readers derive their submission columns from the status enum here, so a new
 * status cannot be silently left out of a sum.
 */
import {
  type GameWordGame,
  type WordSubmissionStatus,
  wordSubmissionStatusSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { z } from 'zod';

import { createLogger } from '../observability/logger';

const log = createLogger('word-category-counts');

export const WORD_SUBMISSION_STATUSES = wordSubmissionStatusSchema.options;

/** Counter column holding one submission status, qualified by `alias` when given. */
export function submissionCountColumn(status: WordSubmissionStatus, alias?: string): string {
  return `${alias === undefined ? '' : `${alias}.`}submissions_${status}`;
}

/** SQL sum of every submission status column of one counter row. */
export function submissionTotalSql(alias: string): string {
  return WORD_SUBMISSION_STATUSES.map((status) => submissionCountColumn(status, alias)).join(' + ');
}

/**
 * Parses rows that LEFT JOIN word_categories to word_category_counts. Every category has a counter
 * row, so nulls mean the counters are broken; that is logged with the game and the query and
 * thrown, never defaulted.
 */
export function parseCategoryCountRows<Schema extends z.ZodType>(
  schema: Schema,
  rows: unknown[],
  context: { game: GameWordGame; query: string },
): z.output<Schema>[] {
  const parsed = z.array(schema).safeParse(rows);
  if (parsed.success) return parsed.data;
  log.error('word category counter rows failed validation', {
    ...context,
    issues: parsed.error.issues.slice(0, 5),
    error: parsed.error,
  });
  throw new Error(`WORD_CATEGORY_COUNTS_INVALID: ${context.game} ${context.query}`, {
    cause: parsed.error,
  });
}
