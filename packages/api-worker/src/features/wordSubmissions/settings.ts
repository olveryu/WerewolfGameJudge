/** Submission capacity is independent of model budgets and automatic supply switches. */
import {
  WORD_SUBMISSION_DAILY_LIMIT,
  WORD_SUBMISSION_PENDING_LIMIT,
} from '@game-judge/game-engine/product/wordSupply';
import { z } from 'zod';

import { readModelBudgetByOperation } from '../../platform/ai/editorialBudget';

/** Counters are transactionally maintained: intake counters on word_submission_limits, status counts
 * summed over word_category_counts (one row per category). Model history is read through its time
 * index. */
export async function readSubmissionSettings(db: D1Database) {
  const now = new Date();
  const rows = await db.batch([
    db.prepare(`SELECT accepting, pending_count, submission_day, submitted_today
      FROM word_submission_limits WHERE id = 1`),
    db.prepare(`SELECT
      COALESCE(SUM(submissions_pending + submissions_approved), 0) AS awaiting_review,
      COALESCE(SUM(submissions_passed), 0) AS awaiting_publication,
      COALESCE(SUM(submissions_failed), 0) AS failed,
      COALESCE(SUM(submissions_published), 0) AS published
      FROM word_category_counts`),
    db
      .prepare(
        `SELECT
      SUM(claimed_at > ?) AS daily, COUNT(*) AS monthly
      FROM editorial_model_requests WHERE claimed_at > ?`,
      )
      .bind(
        new Date(now.getTime() - 86_400_000).toISOString(),
        new Date(now.getTime() - 30 * 86_400_000).toISOString(),
      ),
  ]);
  const settings = z
    .strictObject({
      accepting: z.union([z.literal(0), z.literal(1)]),
      pending_count: z.int().nonnegative(),
      submission_day: z.string(),
      submitted_today: z.int().nonnegative(),
    })
    .parse(rows[0]?.results[0]);
  const statusCounts = z
    .strictObject({
      awaiting_review: z.int().nonnegative(),
      awaiting_publication: z.int().nonnegative(),
      failed: z.int().nonnegative(),
      published: z.int().nonnegative(),
    })
    .parse(rows[1]?.results[0]);
  const budget = z
    .strictObject({
      daily: z.int().nonnegative().nullable(),
      monthly: z.int().nonnegative(),
    })
    .parse(rows[2]?.results[0]);
  const byOperation = await readModelBudgetByOperation(db);
  return {
    accepting: settings.accepting === 1,
    pending: settings.pending_count,
    pendingLimit: WORD_SUBMISSION_PENDING_LIMIT,
    submittedToday:
      settings.submission_day === now.toISOString().slice(0, 10) ? settings.submitted_today : 0,
    awaitingReview: statusCounts.awaiting_review,
    awaitingPublication: statusCounts.awaiting_publication,
    failed: statusCounts.failed,
    published: statusCounts.published,
    dailyLimit: WORD_SUBMISSION_DAILY_LIMIT,
    modelBudget: {
      dailyUsed: budget.daily ?? 0,
      monthlyUsed: budget.monthly,
      byOperation,
    },
  };
}
