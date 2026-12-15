/**
 * Admin word-supply dashboard backend.
 *
 * Per-game supply stats and manual supply triggers through exhaustive adapters.
 * Game names are whitelisted to table/binding mappings — user input never
 * reaches SQL or env bindings directly.
 */

import {
  GAME_WORD_GAMES,
  type GameWordGame,
  type GameWordsStats,
  type TriggerSupplyResult,
  wordCategoryIdSchema,
  wordCategoryNameSchema,
  type WordLibraryItems,
  type WordSubmissionStatus,
} from '@game-judge/game-engine/product/wordSupply';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';

import type { Env } from '../../env';
import { requireSuppliableFibCategory } from '../../games/fibking/wordSupplyWorkflow';
import { containsIgnoringAsciiCase } from '../../platform/storage/substringSearch';
import { isWordSupplyAvailable } from '../../platform/wordSupply/automaticSupply';
import { requireWordCategory } from '../../platform/wordSupply/categories';
import {
  parseCategoryCountRows,
  submissionCountColumn,
  WORD_SUBMISSION_STATUSES,
} from '../../platform/wordSupply/categoryCounts';
import type { WordSupplyParams } from '../../platform/wordSupply/wordSupplyWorkflow';

export const gameWordGameSchema = z.enum(GAME_WORD_GAMES);

export const triggerSupplySchema = z.strictObject({
  game: gameWordGameSchema,
  category: wordCategoryIdSchema,
});
export type TriggerSupplyInput = z.output<typeof triggerSupplySchema>;

const countSchema = z.int().nonnegative();

const dashboardRowSchema = z.strictObject({
  id: wordCategoryIdSchema,
  name: wordCategoryNameSchema,
  active: countSchema,
  accepted: countSchema,
  rejected: countSchema,
});

const GAME_WORD_WORKFLOWS = {
  fibking: (env: Env) => env.FIB_WORD_SUPPLY,
  undercover: (env: Env) => env.UNDERCOVER_WORD_SUPPLY,
  drawguess: (env: Env) => env.DRAWGUESS_WORD_SUPPLY,
  decrypto: (env: Env) => env.DECRYPTO_WORD_SUPPLY,
  drawbluff: (env: Env) => env.DRAWBLUFF_WORD_SUPPLY,
} satisfies Record<GameWordGame, (env: Env) => Workflow<WordSupplyParams>>;

/**
 * Read the selected game's dashboard. Every number comes from `word_category_counts`, one row per
 * category that the word, pack and submission triggers keep exact (migration 0107), so a read
 * touches about two rows per category and never scans words or submissions. A category without its
 * counter row is a schema fault: the LEFT JOIN yields nulls and the parse throws.
 */
export async function getGameWordsStats(env: Env, game: GameWordGame): Promise<GameWordsStats> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.name, counts.words_active AS active,
      counts.reviews_accepted AS accepted, counts.reviews_rejected AS rejected
     FROM word_categories c
     LEFT JOIN word_category_counts counts ON counts.game = c.game AND counts.category = c.id
     WHERE c.game = ? ORDER BY c.sort_order`,
  )
    .bind(game)
    .all();
  const rows = parseCategoryCountRows(dashboardRowSchema, results, { game, query: 'stats' });
  return {
    game,
    categories: rows.map(({ id, name, active }) => ({ id, name, active })),
    // Model verdicts only: items approved by a human carry no review_json and count in neither.
    reviewDecisions: [
      { decision: 'accepted', count: rows.reduce((sum, row) => sum + row.accepted, 0) },
      { decision: 'rejected', count: rows.reduce((sum, row) => sum + row.rejected, 0) },
    ],
    supplyEnabled: isWordSupplyAvailable(env, game),
  };
}

/** Enqueue a validated manual run; workflow failures propagate to the route error handler. */
export async function triggerGameWordSupply(
  env: Env,
  input: TriggerSupplyInput,
): Promise<TriggerSupplyResult> {
  const parsed = triggerSupplySchema.parse(input);
  // Categories are D1 rows: an unknown one is a 400; fibking also needs a search query.
  if (parsed.game === 'fibking') await requireSuppliableFibCategory(env.DB, parsed.category);
  else await requireWordCategory(env.DB, parsed.game, parsed.category);
  const day = new Date().toISOString().slice(0, 10);
  const runId = crypto.randomUUID();
  const workflowId = `${parsed.game}-manual-${runId}`;
  await GAME_WORD_WORKFLOWS[parsed.game](env).createBatch([
    { id: workflowId, params: { day, runId, category: parsed.category } },
  ]);
  return { game: parsed.game, category: parsed.category, workflowId };
}

// ── Unified library (submissions only) ───────────────────────────────────────

function encodeLibraryCursor(createdAt: string, id: string): string {
  return `${createdAt}|${id}`;
}

function decodeLibraryCursor(cursor: string): { createdAt: string; id: string } {
  const separator = cursor.lastIndexOf('|');
  if (separator <= 0 || separator === cursor.length - 1)
    throw new HTTPException(400, { message: 'INVALID_CURSOR' });
  const createdAt = cursor.slice(0, separator);
  const id = cursor.slice(separator + 1);
  if (Number.isNaN(Date.parse(createdAt)) || id.length === 0)
    throw new HTTPException(400, { message: 'INVALID_CURSOR' });
  return { createdAt, id };
}

export interface ListLibraryItemsInput {
  game: GameWordGame;
  status?: WordSubmissionStatus;
  category?: string;
  search?: string;
  cursor?: string;
}

const LIBRARY_ITEMS_PAGE_SIZE = 30;

const librarySubmissionRowSchema = z.strictObject({
  id: z.string(),
  identity: z.string().min(1),
  batchId: z.string(),
  agentName: z.string(),
  title: z.string(),
  category: z.string(),
  createdAt: z.string(),
  status: z.enum([
    'pending',
    'approved',
    'reviewing',
    'passed',
    'rejected',
    'failed',
    'published',
    'dismissed',
    'unpublished',
    'duplicate',
  ]),
  duplicateOf: z.string().nullable(),
  contentHash: z.string(),
  revision: z.int().nonnegative(),
  materialJson: z.string(),
  verifiedMaterialJson: z.string().nullable(),
});

/** One category's submission count per status; the library totals sum these over the game. */
const libraryCategoryTotalsRowSchema = z.strictObject({
  pending: countSchema,
  approved: countSchema,
  reviewing: countSchema,
  passed: countSchema,
  rejected: countSchema,
  failed: countSchema,
  published: countSchema,
  dismissed: countSchema,
  unpublished: countSchema,
  duplicate: countSchema,
}) satisfies z.ZodType<Record<WordSubmissionStatus, number>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function parseMaterialJson(raw: string | null): Record<string, unknown> | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return isRecord(parsed) ? parsed : null;
}

/** Undercover definition line, from candidate material or submission content. */
function buildUndercoverDefinition(materialJson: string | null): string | null {
  const material = parseMaterialJson(materialJson);
  if (material === null) return null;
  const traits = stringList(material.commonTraits);
  const differences = stringList(material.differences);
  if (traits.length === 0 && differences.length === 0) return null;
  const parts: string[] = [];
  if (traits.length > 0) parts.push(`共性：${traits.join('、')}`);
  if (differences.length > 0) parts.push(`差异：${differences.join('、')}`);
  return `${parts.join('。')}。`;
}

function extractFibDefinition(
  materialJson: string,
  verifiedMaterialJson: string | null,
): string | null {
  // Verified material is the review-verified wording; fall back to the
  // submitted material when the item has not been reviewed.
  for (const raw of [verifiedMaterialJson, materialJson]) {
    const material = parseMaterialJson(raw);
    if (material === null) continue;
    const definition = material.definition;
    if (!isRecord(definition)) continue;
    const coreMeaning = definition.coreMeaning;
    if (typeof coreMeaning === 'string' && coreMeaning.length > 0) return coreMeaning;
  }
  return null;
}

function extractSubmissionDefinition(
  game: GameWordGame,
  materialJson: string,
  verifiedMaterialJson: string | null,
): string | null {
  if (game === 'fibking') return extractFibDefinition(materialJson, verifiedMaterialJson);
  if (game === 'undercover') return buildUndercoverDefinition(verifiedMaterialJson ?? materialJson);
  return null;
}

/** Submission stream, oldest first, keyset-paged on (batch created_at, item
 * id). The game's batches are walked through idx_word_submission_batches_game_created and each
 * batch's items through idx_word_submission_items_batch and sorted per batch. A batch holds at most
 * WORD_SUBMISSION_ITEM_LIMIT items, so an unfiltered page reads at most one page of batches plus
 * their items (about a hundred rows), independent of the library size. A filter that matches few
 * items walks more batches before the page fills.
 * Search matches titles; category is an exact filter. Totals ignore filters and cursor and come
 * from the category counters. Inventory never enters the stream. */
export async function listLibraryItems(
  db: D1Database,
  input: ListLibraryItemsInput,
): Promise<WordLibraryItems> {
  const searchTerm = input.search?.trim();
  const cursor = input.cursor === undefined ? undefined : decodeLibraryCursor(input.cursor);

  const binds: unknown[] = [input.game];
  let where = '';
  if (input.status !== undefined) {
    where += ' AND item.status = ?';
    binds.push(input.status);
  }
  if (input.category !== undefined) {
    where += ' AND item.category = ?';
    binds.push(input.category);
  }
  if (searchTerm !== undefined && searchTerm !== '') {
    const title = containsIgnoringAsciiCase('item.title', searchTerm);
    where += ` AND ${title.sql}`;
    binds.push(...title.params);
  }
  if (cursor !== undefined) {
    // Spelled as a range on created_at so the batch index seeks to the cursor.
    where += ' AND batch.created_at >= ? AND (batch.created_at > ? OR item.id > ?)';
    binds.push(cursor.createdAt, cursor.createdAt, cursor.id);
  }
  const rows = await db
    .prepare(
      `SELECT item.id, item.identity, item.batch_id AS batchId, agent.name AS agentName, item.title, item.category,
        batch.created_at AS createdAt, item.status, item.duplicate_of AS duplicateOf,
        item.content_hash AS contentHash, item.revision,
        item.material_json AS materialJson,
        item.verified_material_json AS verifiedMaterialJson
       FROM word_submission_batches batch
       CROSS JOIN word_submission_items item ON item.batch_id = batch.id
       JOIN word_submission_agents agent ON agent.id = batch.agent_id
       WHERE batch.game = ?${where}
       ORDER BY batch.created_at, item.id LIMIT ${LIBRARY_ITEMS_PAGE_SIZE + 1}`,
    )
    .bind(...binds)
    .all();
  const parsed = z.array(librarySubmissionRowSchema).parse(rows.results);
  const page = parsed.slice(0, LIBRARY_ITEMS_PAGE_SIZE);
  const last = page[page.length - 1];

  // Same LEFT JOIN as the dashboard: a category without its counter row parses as nulls and throws
  // instead of silently dropping out of the sum.
  const totals = await db
    .prepare(
      `SELECT ${WORD_SUBMISSION_STATUSES.map(
        (status) => `${submissionCountColumn(status, 'counts')} AS ${status}`,
      ).join(', ')}
       FROM word_categories c
       LEFT JOIN word_category_counts counts ON counts.game = c.game AND counts.category = c.id
       WHERE c.game = ?`,
    )
    .bind(input.game)
    .all();
  const categoryTotals = parseCategoryCountRows(libraryCategoryTotalsRowSchema, totals.results, {
    game: input.game,
    query: 'library totals',
  });
  // Partial by contract: a status with no submissions is absent, not zero.
  const submissionTotals: Partial<Record<WordSubmissionStatus, number>> = Object.fromEntries(
    WORD_SUBMISSION_STATUSES.map(
      (status) => [status, categoryTotals.reduce((sum, row) => sum + row[status], 0)] as const,
    ).filter(([, count]) => count > 0),
  );

  return {
    game: input.game,
    items: page.map((row) => ({
      id: row.id,
      identity: row.identity,
      batchId: row.batchId,
      agentName: row.agentName,
      game: input.game,
      title: row.title,
      category: row.category,
      definition: extractSubmissionDefinition(
        input.game,
        row.materialJson,
        row.verifiedMaterialJson,
      ),
      createdAt: row.createdAt,
      status: row.status,
      duplicateOf: row.duplicateOf,
      contentHash: row.contentHash,
      revision: row.revision,
    })),
    totals: { submissions: submissionTotals },
    nextCursor:
      parsed.length > LIBRARY_ITEMS_PAGE_SIZE && last !== undefined
        ? encodeLibraryCursor(last.createdAt, last.id)
        : null,
  };
}
