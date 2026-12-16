/**
 * Word categories: the single read/write entry point over `word_categories`, the D1 table that
 * is the authority for which categories exist, their names and order. Code holds no category
 * members; every consumer reads them here and fails fast on an id that is not a row.
 *
 * Admin operations each commit in one D1 batch, log one structured line after the commit and
 * write one `word_category_changes` audit row in the same batch. Merge is the exception that
 * may span batches: submission rewrites are chunked first (each chunk idempotent), then the
 * words, packs, searches, the category row and the audit row commit together, so a failed
 * merge is resumed by running it again.
 *
 * Moving a submission rewrites its category in three places: the column, `material_json` and
 * `verified_material_json`; `content_hash` is recomputed with the ingestion definition and
 * `revision` advances, so admin commands bound to the old content are rejected. Pack
 * `candidates_json`/`generation_json` are raw model snapshots and are never rewritten.
 */
import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import {
  type FibWordSearch,
  type GameWordGame,
  type WordCategory,
  type WordCategoryChangeCounts,
  type WordCategoryId,
  wordCategoryIdSchema,
  wordCategoryNameSchema,
  type WordCategoryReferences,
  type WordCategorySummary,
} from '@game-judge/game-engine/product/wordSupply';
import { z } from 'zod';

import { sha256Hex } from '../crypto/sha256Hex';
import { createLogger } from '../observability/logger';
import { parseCategoryCountRows, submissionTotalSql } from './categoryCounts';
import { decodeDrawMembers } from './wordDrawSets';

const log = createLogger('word-category');

/** Inventory and pack tables per word game; exhaustive so a new word game names its tables. */
const WORD_LIBRARY_TABLES: {
  readonly [TGame in GameWordGame]: {
    readonly wordsTable: string;
    /** Column matching `word_submission_items.identity`. */
    readonly identityColumn: string;
    readonly packsTable: string;
  };
} = {
  fibking: { wordsTable: 'fib_words', identityColumn: 'word', packsTable: 'fib_word_packs' },
  undercover: {
    wordsTable: 'undercover_word_pairs',
    identityColumn: 'id',
    packsTable: 'undercover_word_packs',
  },
  drawguess: {
    wordsTable: 'drawguess_words',
    identityColumn: 'id',
    packsTable: 'drawguess_word_packs',
  },
  decrypto: {
    wordsTable: 'decrypto_words',
    identityColumn: 'id',
    packsTable: 'decrypto_word_packs',
  },
  drawbluff: {
    wordsTable: 'drawbluff_words',
    identityColumn: 'id',
    packsTable: 'drawbluff_word_packs',
  },
};

/** Generated ids: `c` and ten lowercase letters or digits, within WORD_CATEGORY_ID_PATTERN. */
const GENERATED_ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const GENERATED_ID_LENGTH = 10;
/** Shifts every sort_order past the live range so a reorder never collides on UNIQUE. */
const REORDER_OFFSET = 1_000_000;
/** Submission rewrites per D1 batch during a merge. */
const MERGE_SUBMISSION_CHUNK = 100;

export class WordCategoryNotFoundError extends Error {
  constructor(
    readonly game: GameWordGame,
    readonly categoryId: string,
  ) {
    super(`category "${categoryId}" does not exist in ${game}`);
    this.name = 'WordCategoryNotFoundError';
  }
}

export class WordCategoryNameTakenError extends Error {
  constructor(
    readonly game: GameWordGame,
    readonly categoryName: string,
  ) {
    super(`category name "${categoryName}" already exists in ${game}`);
    this.name = 'WordCategoryNameTakenError';
  }
}

export class WordCategoryInUseError extends Error {
  constructor(
    readonly game: GameWordGame,
    readonly categoryId: string,
    readonly references: WordCategoryReferences,
  ) {
    super(`category "${categoryId}" in ${game} is still referenced`);
    this.name = 'WordCategoryInUseError';
  }
}

/**
 * A request that cannot apply as asked (bad permutation, self-merge, unknown words, busy review,
 * packs that are not the source category's).
 */
export class WordCategoryRequestError extends Error {
  constructor(
    readonly reason:
      | 'orderNotPermutation'
      | 'mergeIntoSelf'
      | 'wordsNotFound'
      | 'submissionsReviewing'
      | 'packsNotFound',
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WordCategoryRequestError';
  }
}

const isAdultSchema = z.union([z.literal(0), z.literal(1)]).transform((flag) => flag === 1);

const categoryRowSchema = z.strictObject({
  id: wordCategoryIdSchema,
  name: wordCategoryNameSchema,
  isAdult: isAdultSchema,
});

/** A category as read from D1, with the audience flag word supply needs. */
export type WordCategoryRecord = WordCategory & { readonly isAdult: boolean };

const countSchema = z.int().nonnegative();

export async function listWordCategories(
  db: D1Database,
  game: GameWordGame,
): Promise<readonly WordCategoryRecord[]> {
  const { results } = await db
    .prepare(
      'SELECT id, name, is_adult AS isAdult FROM word_categories WHERE game = ? ORDER BY sort_order',
    )
    .bind(game)
    .all();
  return z.array(categoryRowSchema).parse(results);
}

/**
 * The row for a well-formed id (callers parse ids with `wordCategoryIdSchema` at their boundary);
 * no row throws WordCategoryNotFoundError.
 */
export async function requireWordCategory(
  db: D1Database,
  game: GameWordGame,
  categoryId: WordCategoryId,
): Promise<WordCategoryRecord> {
  const row = await db
    .prepare('SELECT id, name, is_adult AS isAdult FROM word_categories WHERE game = ? AND id = ?')
    .bind(game, categoryId)
    .first();
  if (row === null) throw new WordCategoryNotFoundError(game, categoryId);
  return categoryRowSchema.parse(row);
}

/** Whether a fibking category has any search query, the evidence supply generates from. */
export async function hasFibWordSearches(
  db: D1Database,
  categoryId: WordCategoryId,
): Promise<boolean> {
  const row = await db
    .prepare('SELECT EXISTS (SELECT 1 FROM fib_word_searches WHERE category = ?) AS found')
    .bind(categoryId)
    .first();
  return z.strictObject({ found: z.union([z.literal(0), z.literal(1)]) }).parse(row).found === 1;
}

/** Admin list: every category in order with its reference counts, read from the category counters
 * the word, pack and submission triggers keep exact (migration 0107) instead of regrouping those
 * tables. A category without its counter row is a schema fault: the parse throws on the nulls. */
export async function listWordCategorySummaries(
  db: D1Database,
  game: GameWordGame,
): Promise<WordCategorySummary[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.name, c.sort_order AS sortOrder, c.is_adult AS isAdult,
        counts.words_active AS activeWords, counts.words_total AS totalWords, counts.packs AS packs,
        ${submissionTotalSql('counts')} AS submissions
       FROM word_categories c
       LEFT JOIN word_category_counts counts ON counts.game = c.game AND counts.category = c.id
       WHERE c.game = ? ORDER BY c.sort_order`,
    )
    .bind(game)
    .all();
  const rows = parseCategoryCountRows(
    z.strictObject({
      id: wordCategoryIdSchema,
      name: wordCategoryNameSchema,
      sortOrder: countSchema,
      isAdult: isAdultSchema,
      activeWords: countSchema,
      totalWords: countSchema,
      packs: countSchema,
      submissions: countSchema,
    }),
    results,
    { game, query: 'category summaries' },
  );
  if (game !== 'fibking') return rows.map((row) => ({ ...row, searches: null }));
  const searches = await db
    .prepare('SELECT id, category, query FROM fib_word_searches ORDER BY id')
    .all();
  const searchRows = z
    .array(z.strictObject({ id: countSchema, category: z.string(), query: z.string().min(1) }))
    .parse(searches.results);
  return rows.map((row) => ({
    ...row,
    searches: searchRows
      .filter((search) => search.category === row.id)
      .map(({ id, query }) => ({ id, query })),
  }));
}

function generateCategoryId(): WordCategoryId {
  const bytes = crypto.getRandomValues(new Uint8Array(GENERATED_ID_LENGTH));
  const suffix = Array.from(
    bytes,
    (byte) => GENERATED_ID_ALPHABET[byte % GENERATED_ID_ALPHABET.length],
  ).join('');
  return wordCategoryIdSchema.parse(`c${suffix}`);
}

interface AuditInput {
  readonly game: GameWordGame;
  readonly operation:
    | 'create'
    | 'rename'
    | 'reorder'
    | 'moveWords'
    | 'movePacks'
    | 'mergeSubmissions'
    | 'merge'
    | 'delete'
    | 'addSearch'
    | 'setAudience';
  readonly category: string | null;
  readonly targetCategory: string | null;
  readonly detail: Record<string, unknown>;
}

function auditInsert(db: D1Database, id: string, input: AuditInput): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO word_category_changes
        (id, game, operation, category, target_category, detail_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      input.game,
      input.operation,
      input.category,
      input.targetCategory,
      JSON.stringify(input.detail),
      new Date().toISOString(),
    );
}

function auditStatement(db: D1Database, input: AuditInput): D1PreparedStatement {
  return auditInsert(db, crypto.randomUUID(), input);
}

/** A batch statement; `countAs` names the change count its own written rows add to. */
interface AuditedWrite {
  readonly statement: D1PreparedStatement;
  readonly countAs?: keyof WordCategoryChangeCounts;
}

const auditedCountsSchema = z.looseObject({
  words: countSchema,
  packs: countSchema,
  submissions: countSchema,
  searches: countSchema,
});

/**
 * Runs `writes` with their audit row in one batch and returns `base` plus, per `countAs` key,
 * the rows those statements actually wrote. A row edited between the caller's read and this
 * batch makes the guarded statements write fewer (or more) rows than planned, so neither the
 * result nor the audit may carry read-time counts.
 *
 * The audit row is inserted first with the counts at `base`; after each counted statement an
 * UPDATE adds SQLite's `changes()` to its key, and the batch ends by reading the row back, so the
 * audit and the result are one value. `changes()` is the row count of the most recently completed
 * INSERT/UPDATE/DELETE on the connection, excluding writes made by triggers and foreign key
 * actions (https://sqlite.org/c3ref/changes.html), and a D1 batch runs its statements in order as
 * one transaction, so it reads exactly the statement before it.
 */
async function auditedBatch(
  db: D1Database,
  audit: AuditInput,
  base: WordCategoryChangeCounts,
  writes: readonly AuditedWrite[],
): Promise<WordCategoryChangeCounts> {
  const auditId = crypto.randomUUID();
  const statements: D1PreparedStatement[] = [
    auditInsert(db, auditId, { ...audit, detail: { ...audit.detail, ...base } }),
  ];
  for (const write of writes) {
    statements.push(write.statement);
    if (write.countAs === undefined) continue;
    const path = `$.${write.countAs}`;
    statements.push(
      db
        .prepare(
          `UPDATE word_category_changes
           SET detail_json = json_set(detail_json, ?, json_extract(detail_json, ?) + changes())
           WHERE id = ?`,
        )
        .bind(path, path, auditId),
    );
  }
  statements.push(
    db
      .prepare('SELECT detail_json AS detail FROM word_category_changes WHERE id = ?')
      .bind(auditId),
  );
  const results = await db.batch(statements);
  const readBack = results.at(-1)?.results;
  const row = z.tuple([z.strictObject({ detail: z.string() })]).parse(readBack);
  const { words, packs, submissions, searches } = auditedCountsSchema.parse(
    JSON.parse(row[0].detail),
  );
  return { words, packs, submissions, searches };
}

const NO_CHANGES: WordCategoryChangeCounts = { words: 0, packs: 0, submissions: 0, searches: 0 };

/**
 * D1 reports a constraint by its SQLite message; the constraint, not a pre-read, decides the
 * outcome, so concurrent writers get the same refusal as sequential ones.
 */
const NAME_UNIQUE_VIOLATION =
  'UNIQUE constraint failed: word_categories.game, word_categories.name';
const FOREIGN_KEY_VIOLATION = 'FOREIGN KEY constraint failed';
/** The 0100 trigger's abort when a write would change the category of a submission under review. */
const REVIEW_KEEPS_CATEGORY = 'word_submission_items under review keep their category';

function violates(error: unknown, constraint: string): error is Error {
  return error instanceof Error && error.message.includes(constraint);
}

/** Runs a name-writing batch, turning the per-game name UNIQUE into WordCategoryNameTakenError. */
async function batchWritingName(
  db: D1Database,
  game: GameWordGame,
  name: string,
  statements: D1PreparedStatement[],
): Promise<void> {
  try {
    await db.batch(statements);
  } catch (error) {
    if (violates(error, NAME_UNIQUE_VIOLATION)) throw new WordCategoryNameTakenError(game, name);
    throw error;
  }
}

/**
 * New category at the end of the list; the id is generated, the caller supplies only the name,
 * already parsed with `wordCategoryNameSchema` (the D1 CHECK is the backstop).
 */
export async function createWordCategory(
  db: D1Database,
  game: GameWordGame,
  name: string,
): Promise<WordCategory> {
  const id = generateCategoryId();
  await batchWritingName(db, game, name, [
    db
      .prepare(
        `INSERT INTO word_categories (game, id, name, sort_order)
         SELECT ?, ?, ?, COALESCE(MAX(sort_order) + 1, 0) FROM word_categories WHERE game = ?`,
      )
      .bind(game, id, name, game),
    auditStatement(db, {
      game,
      operation: 'create',
      category: id,
      targetCategory: null,
      detail: { name },
    }),
  ]);
  log.info('create', { op: 'create', game, id, name });
  return { id, name };
}

export async function renameWordCategory(
  db: D1Database,
  game: GameWordGame,
  id: WordCategoryId,
  name: string,
): Promise<WordCategory> {
  const category = await requireWordCategory(db, game, id);
  await batchWritingName(db, game, name, [
    db
      .prepare('UPDATE word_categories SET name = ? WHERE game = ? AND id = ?')
      .bind(name, game, category.id),
    auditStatement(db, {
      game,
      operation: 'rename',
      category: category.id,
      targetCategory: null,
      detail: { from: category.name, to: name },
    }),
  ]);
  log.info('rename', { op: 'rename', game, id: category.id, from: category.name, to: name });
  return { id: category.id, name };
}

/**
 * Marks a category adult or general. Its words move between the pool's two `word_draw_index`
 * rows through the 0105 trigger on `word_categories.is_adult`, in the same batch as the audit row.
 */
export async function setWordCategoryAudience(
  db: D1Database,
  game: GameWordGame,
  id: WordCategoryId,
  isAdult: boolean,
): Promise<{ readonly id: WordCategoryId; readonly isAdult: boolean }> {
  const row = await db
    .prepare('SELECT is_adult FROM word_categories WHERE game = ? AND id = ?')
    .bind(game, id)
    .first();
  if (row === null) throw new WordCategoryNotFoundError(game, id);
  const from = z.strictObject({ is_adult: isAdultSchema }).parse(row).is_adult;
  const [, , indexResult] = await db.batch([
    db
      .prepare('UPDATE word_categories SET is_adult = ? WHERE game = ? AND id = ?')
      .bind(isAdult ? 1 : 0, game, id),
    auditStatement(db, {
      game,
      operation: 'setAudience',
      category: id,
      targetCategory: null,
      detail: { from, to: isAdult },
    }),
    db
      .prepare('SELECT is_adult, members FROM word_draw_index WHERE pool = ? ORDER BY is_adult')
      .bind(game),
  ]);
  if (indexResult === undefined) throw new Error('[FAIL-FAST] setAudience index read missing');
  const indexRows = z
    .array(z.strictObject({ is_adult: z.int(), members: z.string() }))
    .parse(indexResult.results);
  log.info('setAudience', {
    op: 'setAudience',
    game,
    id,
    from,
    to: isAdult,
    indexMembers: indexRows.map((indexRow) => ({
      isAdult: indexRow.is_adult,
      members: decodeDrawMembers(indexRow.members).length,
    })),
  });
  return { id, isAdult };
}

/** `ids` must be exactly the current categories, in the new order. */
export async function reorderWordCategories(
  db: D1Database,
  game: GameWordGame,
  ids: readonly string[],
): Promise<void> {
  const current = await listWordCategories(db, game);
  const currentIds = new Set<string>(current.map((category) => category.id));
  if (
    ids.length !== current.length ||
    new Set(ids).size !== ids.length ||
    !ids.every((id) => currentIds.has(id))
  ) {
    throw new WordCategoryRequestError(
      'orderNotPermutation',
      `order for ${game} must list each of its ${current.length} categories exactly once`,
    );
  }
  await db.batch([
    db
      .prepare('UPDATE word_categories SET sort_order = sort_order + ? WHERE game = ?')
      .bind(REORDER_OFFSET, game),
    ...ids.map((id, index) =>
      db
        .prepare('UPDATE word_categories SET sort_order = ? WHERE game = ? AND id = ?')
        .bind(index, game, id),
    ),
    auditStatement(db, {
      game,
      operation: 'reorder',
      category: null,
      targetCategory: null,
      detail: { ids },
    }),
  ]);
  log.info('reorder', { op: 'reorder', game, count: ids.length });
}

const submissionMaterialSchema = z.looseObject({ category: z.string() });
const submissionRowSchema = z.strictObject({
  id: z.string().min(1),
  status: z.string(),
  materialJson: z.string(),
  verifiedMaterialJson: z.string().nullable(),
});
type SubmissionRow = z.output<typeof submissionRowSchema>;

function recategorize(raw: string, to: WordCategoryId): Record<string, unknown> {
  return { ...submissionMaterialSchema.parse(JSON.parse(raw)), category: to };
}

/**
 * One submission rewrite, guarded on `category <> to`: a submission already in `to` (a rerun
 * after a partial merge, or one moved there since the read) is skipped and writes no row. A
 * submission that went under review since the read is not skipped: the 0100 trigger aborts the
 * batch (see `batchRewritingSubmissions`).
 */
async function submissionRewrite(
  db: D1Database,
  game: GameWordGame,
  row: SubmissionRow,
  to: WordCategoryId,
): Promise<D1PreparedStatement> {
  const material = recategorize(row.materialJson, to);
  const verified =
    row.verifiedMaterialJson === null ? null : recategorize(row.verifiedMaterialJson, to);
  const contentHash = await sha256Hex(canonicalJson({ game, content: material }));
  return db
    .prepare(
      `UPDATE word_submission_items
       SET category = ?, material_json = ?, verified_material_json = ?, content_hash = ?,
         revision = revision + 1
       WHERE id = ? AND game = ? AND category <> ?`,
    )
    .bind(
      to,
      JSON.stringify(material),
      verified === null ? null : JSON.stringify(verified),
      contentHash,
      row.id,
      game,
      to,
    );
}

/**
 * Runs a batch that rewrites submissions, turning the 0100 review trigger's abort into the
 * `submissionsReviewing` refusal. The trigger decides, so a submission that went under review
 * after the caller's read is refused like one that already was; D1 rolls the whole batch back.
 * The trigger's message ends with the id of the row that aborted (RAISE takes an expression
 * since SQLite 3.47), so the refusal carries that message and keeps the D1 error as its cause.
 * Any other error is not a refusal and is rethrown unchanged.
 */
async function batchRewritingSubmissions<T>(describe: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!violates(error, REVIEW_KEEPS_CATEGORY)) throw error;
    throw new WordCategoryRequestError('submissionsReviewing', `${describe}: ${error.message}`, {
      cause: error,
    });
  }
}

function assertNoneReviewing(game: GameWordGame, rows: readonly SubmissionRow[]): void {
  const reviewing = rows.filter((row) => row.status === 'reviewing').map((row) => row.id);
  if (reviewing.length > 0) {
    throw new WordCategoryRequestError(
      'submissionsReviewing',
      `${game} submissions under review cannot change category: ${reviewing.join(', ')}`,
    );
  }
}

const SUBMISSION_COLUMNS = `id, status, material_json AS materialJson,
  verified_material_json AS verifiedMaterialJson`;

/** Move single words (by inventory identity) and their submissions; packs stay where they ran. */
export async function moveWordsToCategory(
  db: D1Database,
  game: GameWordGame,
  identities: readonly string[],
  toId: WordCategoryId,
): Promise<WordCategoryChangeCounts> {
  // The identity count is bounded by the route's body schema.
  const to = await requireWordCategory(db, game, toId);
  const { wordsTable, identityColumn } = WORD_LIBRARY_TABLES[game];
  const identityJson = JSON.stringify([...new Set(identities)]);
  const [words, submissions] = await db.batch([
    db
      .prepare(
        `SELECT ${identityColumn} AS identity, category FROM ${wordsTable}
         WHERE ${identityColumn} IN (SELECT value FROM json_each(?))`,
      )
      .bind(identityJson),
    db
      .prepare(
        `SELECT identity, category, ${SUBMISSION_COLUMNS} FROM word_submission_items
         WHERE game = ? AND identity IN (SELECT value FROM json_each(?))`,
      )
      .bind(game, identityJson),
  ]);
  if (words === undefined || submissions === undefined)
    throw new Error('[FAIL-FAST] word category move reads missing');
  const wordRows = z
    .array(z.strictObject({ identity: z.string(), category: z.string() }))
    .parse(words.results);
  const submissionRows = z
    .array(submissionRowSchema.extend({ identity: z.string(), category: z.string() }))
    .parse(submissions.results);
  const known = new Set([
    ...wordRows.map((row) => row.identity),
    ...submissionRows.map((row) => row.identity),
  ]);
  const requested = [...new Set(identities)];
  const missing = requested.filter((identity) => !known.has(identity));
  if (missing.length > 0) {
    throw new WordCategoryRequestError(
      'wordsNotFound',
      `${game} has no words or submissions for: ${missing.join(', ')}`,
    );
  }
  // No pre-read of review status: the batch below is atomic and the 0100 trigger refuses a
  // submission under review, read before or after this point.
  const movingSubmissions = submissionRows.filter((row) => row.category !== to.id);
  const rewrites = await Promise.all(
    movingSubmissions.map((row) => submissionRewrite(db, game, row, to.id)),
  );
  // Guarded writes: a word or submission already in `to` (or moved there since the read) is
  // skipped, so the counts come from what the statements wrote.
  const counts = await batchRewritingSubmissions(
    `${game} move of ${requested.join(', ')} to ${to.id}`,
    () =>
      auditedBatch(
        db,
        {
          game,
          operation: 'moveWords',
          category: null,
          targetCategory: to.id,
          detail: { identities: requested },
        },
        NO_CHANGES,
        [
          {
            statement: db
              .prepare(
                `UPDATE ${wordsTable} SET category = ?
                 WHERE ${identityColumn} IN (SELECT value FROM json_each(?)) AND category <> ?`,
              )
              .bind(to.id, identityJson, to.id),
            countAs: 'words',
          },
          ...rewrites.map((statement) => ({ statement, countAs: 'submissions' as const })),
        ],
      ),
  );
  log.info('moveWords', { op: 'moveWords', game, to: to.id, ...counts });
  return counts;
}

/**
 * Move generation packs of `from` to `to` by pack id; words and submissions stay (they move with
 * `moveWordsToCategory`). Every id must be a pack of `from`, or of `to` already (a rerun of a
 * committed move): anything else is refused before writing, so a wrong list never half-applies.
 * The UPDATE is guarded on `from` and the (game, category) foreign key refuses a `to` deleted
 * since the read.
 */
export async function movePacksToCategory(
  db: D1Database,
  game: GameWordGame,
  fromId: WordCategoryId,
  packIds: readonly string[],
  toId: WordCategoryId,
): Promise<WordCategoryChangeCounts> {
  // The id count is bounded by the route's body schema.
  const requested = [...new Set(packIds)];
  const from = await requireWordCategory(db, game, fromId);
  const to = await requireWordCategory(db, game, toId);
  const { packsTable } = WORD_LIBRARY_TABLES[game];
  const idJson = JSON.stringify(requested);
  const { results } = await db
    .prepare(`SELECT id, category FROM ${packsTable} WHERE id IN (SELECT value FROM json_each(?))`)
    .bind(idJson)
    .all();
  const packRows = z.array(z.strictObject({ id: z.string(), category: z.string() })).parse(results);
  const placed = new Map(packRows.map((row) => [row.id, row.category]));
  const refused = requested.filter((id) => {
    const category = placed.get(id);
    return category !== from.id && category !== to.id;
  });
  if (refused.length > 0) {
    throw new WordCategoryRequestError(
      'packsNotFound',
      `${game} "${from.id}" has no packs: ${refused.join(', ')}`,
    );
  }
  const moving = packRows.filter((row) => row.category === from.id).map((row) => row.id);
  // The guarded UPDATE's own change count is what moved: a pack moved elsewhere since the read
  // is skipped, so neither the result nor the audit may report the planned count.
  const counts = await auditedBatch(
    db,
    {
      game,
      operation: 'movePacks',
      category: from.id,
      targetCategory: to.id,
      detail: { packIds: requested },
    },
    NO_CHANGES,
    [
      {
        statement: db
          .prepare(
            `UPDATE ${packsTable} SET category = ?
             WHERE id IN (SELECT value FROM json_each(?)) AND category = ?`,
          )
          .bind(to.id, JSON.stringify(moving), from.id),
        countAs: 'packs',
      },
    ],
  );
  log.info('movePacks', {
    op: 'movePacks',
    game,
    from: from.id,
    to: to.id,
    requested: requested.length,
    planned: moving.length,
    ...counts,
  });
  return counts;
}

/** Move everything in `from` to `to` (words, packs, submissions, searches), then delete `from`. */
export async function mergeWordCategory(
  db: D1Database,
  game: GameWordGame,
  fromId: WordCategoryId,
  toId: WordCategoryId,
): Promise<WordCategoryChangeCounts> {
  const from = await requireWordCategory(db, game, fromId);
  const to = await requireWordCategory(db, game, toId);
  if (from.id === to.id)
    throw new WordCategoryRequestError(
      'mergeIntoSelf',
      `cannot merge ${game} "${from.id}" into itself`,
    );
  const { wordsTable, packsTable } = WORD_LIBRARY_TABLES[game];
  // Ordered so a rerun chunks the remaining submissions the way the interrupted run did.
  const { results } = await db
    .prepare(
      `SELECT ${SUBMISSION_COLUMNS} FROM word_submission_items WHERE game = ? AND category = ?
       ORDER BY id`,
    )
    .bind(game, from.id)
    .all();
  const submissionRows = z.array(submissionRowSchema).parse(results);
  // Chunks commit one by one, so a submission already under review is refused before the first
  // and none moves. One that goes under review mid-merge aborts its chunk through the 0100
  // trigger; the chunks before it stay committed, each with its own `mergeSubmissions` audit row
  // in the same batch, so a rerun once the review ends skips them (the rewrite's guard) and the
  // audit rows of all runs add up to the submissions actually rewritten. `done`/`total` count this
  // run only: `total` is what this run read in `from`, so a rerun after an interruption starts
  // again from 0 of the submissions still left (e.g. 50/50 after 100 of 150 moved earlier).
  assertNoneReviewing(game, submissionRows);
  let submissions = 0;
  for (let start = 0; start < submissionRows.length; start += MERGE_SUBMISSION_CHUNK) {
    const chunk = submissionRows.slice(start, start + MERGE_SUBMISSION_CHUNK);
    const rewrites = await Promise.all(chunk.map((row) => submissionRewrite(db, game, row, to.id)));
    const done = start + chunk.length;
    const written = await batchRewritingSubmissions(
      `${game} merge ${from.id}→${to.id} after ${start} submissions`,
      () =>
        auditedBatch(
          db,
          {
            game,
            operation: 'mergeSubmissions',
            category: from.id,
            targetCategory: to.id,
            detail: { done, total: submissionRows.length },
          },
          NO_CHANGES,
          rewrites.map((statement) => ({ statement, countAs: 'submissions' as const })),
        ),
    );
    submissions += written.submissions;
    log.info('merge submissions chunk', {
      op: 'merge',
      game,
      from: from.id,
      to: to.id,
      done,
      total: submissionRows.length,
      submissions: written.submissions,
    });
  }
  // Every submission must have left `from` in the chunks above; none may ride the final batch.
  const remaining = await countReferences(db, game, from.id);
  if (remaining.submissions > 0)
    throw new Error(
      `[FAIL-FAST] ${game} merge ${from.id}→${to.id} left ${remaining.submissions} submissions behind`,
    );
  // Words, packs and searches move with the delete below; their counts are what those UPDATEs
  // wrote, since rows can join `from` between the count above and this batch. `submissions` is
  // this run's chunks; the `mergeSubmissions` rows also hold the chunks of an interrupted run.
  const counts = await auditedBatch(
    db,
    {
      game,
      operation: 'merge',
      category: from.id,
      targetCategory: to.id,
      detail: { fromName: from.name, toName: to.name },
    },
    { ...NO_CHANGES, submissions },
    [
      {
        statement: db
          .prepare(`UPDATE ${wordsTable} SET category = ? WHERE category = ?`)
          .bind(to.id, from.id),
        countAs: 'words',
      },
      {
        statement: db
          .prepare(`UPDATE ${packsTable} SET category = ? WHERE category = ?`)
          .bind(to.id, from.id),
        countAs: 'packs',
      },
      ...(game === 'fibking'
        ? [
            {
              statement: db
                .prepare('UPDATE fib_word_searches SET category = ? WHERE category = ?')
                .bind(to.id, from.id),
              countAs: 'searches' as const,
            },
          ]
        : []),
      {
        statement: db
          .prepare('DELETE FROM word_categories WHERE game = ? AND id = ?')
          .bind(game, from.id),
      },
    ],
  );
  log.info('merge', { op: 'merge', game, from: from.id, to: to.id, ...counts });
  return counts;
}

async function countReferences(
  db: D1Database,
  game: GameWordGame,
  id: WordCategoryId,
): Promise<WordCategoryReferences> {
  const { wordsTable, packsTable } = WORD_LIBRARY_TABLES[game];
  const row = await db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM ${wordsTable} WHERE category = ?1) AS words,
        (SELECT COUNT(*) FROM ${packsTable} WHERE category = ?1) AS packs,
        (SELECT COUNT(*) FROM word_submission_items WHERE game = ?2 AND category = ?1) AS submissions,
        ${game === 'fibking' ? '(SELECT COUNT(*) FROM fib_word_searches WHERE category = ?1)' : '0'} AS searches`,
    )
    .bind(id, game)
    .first();
  return z
    .strictObject({
      words: countSchema,
      packs: countSchema,
      submissions: countSchema,
      searches: countSchema,
    })
    .parse(row);
}

/**
 * Deletes an empty category. The foreign keys decide: a referenced category fails the DELETE,
 * and only then are its references counted so the refusal says who still uses it.
 */
export async function deleteWordCategory(
  db: D1Database,
  game: GameWordGame,
  id: WordCategoryId,
): Promise<void> {
  const category = await requireWordCategory(db, game, id);
  try {
    await db.batch([
      db.prepare('DELETE FROM word_categories WHERE game = ? AND id = ?').bind(game, category.id),
      auditStatement(db, {
        game,
        operation: 'delete',
        category: category.id,
        targetCategory: null,
        detail: { name: category.name },
      }),
    ]);
  } catch (error) {
    if (!violates(error, FOREIGN_KEY_VIOLATION)) throw error;
    const references = await countReferences(db, game, category.id);
    log.warn('delete refused: category in use', {
      op: 'delete',
      game,
      id: category.id,
      ...references,
    });
    throw new WordCategoryInUseError(game, category.id, references);
  }
  log.info('delete', { op: 'delete', game, id: category.id, name: category.name });
}

/**
 * Appends a fibking search query (non-blank, parsed by the caller); queries are never edited or
 * removed (packs reference them; 0100 enforces both in D1).
 */
export async function addFibWordSearch(
  db: D1Database,
  categoryId: WordCategoryId,
  query: string,
): Promise<FibWordSearch> {
  const category = await requireWordCategory(db, 'fibking', categoryId);
  const [inserted] = await db.batch<{ id: number }>([
    db
      .prepare(
        `INSERT INTO fib_word_searches (id, category, query, created_at)
         SELECT COALESCE(MAX(id) + 1, 0), ?, ?, ? FROM fib_word_searches RETURNING id`,
      )
      .bind(category.id, query, new Date().toISOString()),
    auditStatement(db, {
      game: 'fibking',
      operation: 'addSearch',
      category: category.id,
      targetCategory: null,
      detail: { query },
    }),
  ]);
  const id = countSchema.parse(inserted?.results[0]?.id);
  log.info('addSearch', { op: 'addSearch', game: 'fibking', id: category.id, searchId: id });
  return { id, query };
}
