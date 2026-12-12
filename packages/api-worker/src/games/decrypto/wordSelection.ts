/**
 * Idempotent eight-keyword allocation through the shared word draw; retries replay the
 * per-game snapshot, and every participant's seen record is written with it.
 */

import type {
  DecryptoEffect,
  DecryptoKeywordSets,
} from '@game-judge/game-engine/games/decrypto/public';
import { z } from 'zod';

import type { WorkerEffectRoomIdentity } from '../../platform/gameModules/runtimeGameModule';
import type { SqlCondition } from '../../platform/storage/sqlCondition';
import { drawAndCommitWords, type WordDrawPick } from '../../platform/wordSupply/wordDraw';
import { loadActiveWordRows } from '../../platform/wordSupply/wordPool';

/** Keywords per game: four for each team. */
const DECRYPTO_KEYWORD_COUNT = 8;
const KEYWORDS_PER_TEAM = 4;

export interface SelectDecryptoWordsInput {
  readonly db: D1Database;
  readonly roomIdentity: WorkerEffectRoomIdentity;
  /** Its payload names the accounts at the table; their seen records steer the draw. */
  readonly effect: Extract<DecryptoEffect, { type: 'decrypto.words.select' }>;
  /** Room setting: adult-category words join the draw only when true. */
  readonly includesAdultWords: boolean;
}

const keywordSetsSchema = z.strictObject({
  blue: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1), z.string().min(1)]),
  purple: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1), z.string().min(1)]),
});

const selectionRowSchema = z.strictObject({
  room_creation_id: z.string().min(1),
  request_id: z.string().min(1),
  keywords_json: z.string(),
});

const poolWordRowSchema = z.strictObject({
  ordinal: z.int().positive(),
  word: z.string().min(1),
  status: z.enum(['active', 'disabled']),
});
type DecryptoPoolWord = z.output<typeof poolWordRowSchema>;

async function readSelection(input: SelectDecryptoWordsInput): Promise<DecryptoKeywordSets | null> {
  const { db, roomIdentity, effect } = input;
  const row = await db
    .prepare(
      `SELECT room_creation_id, request_id, keywords_json
       FROM decrypto_round_word_selections
       WHERE room_id = ? AND game_sequence = ?`,
    )
    .bind(roomIdentity.roomId, effect.payload.gameSequence)
    .first();
  if (row === null) return null;
  const selection = selectionRowSchema.parse(row);
  if (
    selection.room_creation_id !== roomIdentity.creationId ||
    selection.request_id !== effect.payload.requestId
  )
    throw new Error('[FAIL-FAST] Decrypto keyword selection identity conflict');
  return keywordSetsSchema.parse(JSON.parse(selection.keywords_json));
}

/**
 * Load active words by draw ordinal. The query filters on the ordinal alone (the unique
 * draw-ordinal index); the status filter runs on the loaded rows.
 */
function loadDecryptoPoolWords(
  db: D1Database,
  ordinals: readonly number[],
): Promise<ReadonlyMap<number, DecryptoPoolWord>> {
  return loadActiveWordRows({
    db,
    ordinals,
    usedWords: new Set(),
    schema: poolWordRowSchema,
    query: (placeholders) =>
      `SELECT draw_ordinal AS ordinal, word, status FROM decrypto_words
       WHERE draw_ordinal IN (${placeholders})`,
  });
}

/**
 * Split exactly eight picks into the two teams' keywords. Runs while the snapshot statement
 * is built, so a short draw fails before anything is written.
 */
function keywordSets(
  input: SelectDecryptoWordsInput,
  picks: readonly WordDrawPick<DecryptoPoolWord>[],
): DecryptoKeywordSets {
  if (picks.length !== DECRYPTO_KEYWORD_COUNT) {
    throw new Error(
      `[FAIL-FAST] Decrypto requires at least eight active keywords: drew ${picks.length} (includesAdultWords ${input.includesAdultWords})`,
    );
  }
  const words = picks.map((pick) => pick.item.word);
  return keywordSetsSchema.parse({
    blue: words.slice(0, KEYWORDS_PER_TEAM),
    purple: words.slice(KEYWORDS_PER_TEAM, DECRYPTO_KEYWORD_COUNT),
  });
}

function createSnapshotStatement(
  input: SelectDecryptoWordsInput,
  picks: readonly WordDrawPick<DecryptoPoolWord>[],
  seenUnchanged: SqlCondition,
): D1PreparedStatement {
  const { db, roomIdentity, effect } = input;
  return db
    .prepare(
      `INSERT INTO decrypto_round_word_selections
         (room_id, room_creation_id, game_sequence, request_id, keywords_json, selected_at)
       SELECT id, ?, ?, ?, ?, ?
       FROM rooms
       WHERE id = ? AND code = ? AND creation_id = ? AND game_type = 'decrypto' AND status = 'active'
         AND ${seenUnchanged.sql}
       ON CONFLICT (room_id, game_sequence) DO NOTHING`,
    )
    .bind(
      roomIdentity.creationId,
      effect.payload.gameSequence,
      effect.payload.requestId,
      JSON.stringify(keywordSets(input, picks)),
      new Date().toISOString(),
      roomIdentity.roomId,
      roomIdentity.roomCode,
      roomIdentity.creationId,
      ...seenUnchanged.params,
    );
}

function snapshotCommittedCondition(
  input: SelectDecryptoWordsInput,
  picks: readonly WordDrawPick<DecryptoPoolWord>[],
): SqlCondition {
  const { roomIdentity, effect } = input;
  return {
    sql: `EXISTS (SELECT 1 FROM decrypto_round_word_selections
      WHERE room_id = ? AND game_sequence = ? AND room_creation_id = ? AND request_id = ?
        AND keywords_json = ?)`,
    params: [
      roomIdentity.roomId,
      effect.payload.gameSequence,
      roomIdentity.creationId,
      effect.payload.requestId,
      JSON.stringify(keywordSets(input, picks)),
    ],
  };
}

/**
 * Replay this game's keyword snapshot, or draw eight keywords the table has not seen
 * (seen ones fill in when unseen ones run out) and record the snapshot and the seen words
 * in one D1 transaction.
 */
export async function getOrCreateDecryptoWordSelection(
  input: SelectDecryptoWordsInput,
): Promise<DecryptoKeywordSets> {
  const { db, roomIdentity, effect } = input;
  const existing = await readSelection(input);
  if (existing !== null) return existing;
  const room = await db
    .prepare(
      `SELECT id FROM rooms
       WHERE id = ? AND code = ? AND creation_id = ? AND game_type = 'decrypto' AND status = 'active'`,
    )
    .bind(roomIdentity.roomId, roomIdentity.roomCode, roomIdentity.creationId)
    .first();
  if (room === null) throw new Error('[FAIL-FAST] Decrypto word selection requires a live room');
  const result = await drawAndCommitWords({
    db,
    pool: 'decrypto',
    includesAdultWords: input.includesAdultWords,
    participantUserIds: effect.payload.participantUserIds,
    count: DECRYPTO_KEYWORD_COUNT,
    seenPolicy: 'preferUnseen',
    loadItems: (ordinals) => loadDecryptoPoolWords(db, ordinals),
    readSnapshot: () => readSelection(input),
    createSnapshotStatement: (picks, seenUnchanged) =>
      createSnapshotStatement(input, picks, seenUnchanged),
    snapshotCommittedCondition: (picks) => snapshotCommittedCondition(input, picks),
  });
  if (result.kind === 'exhausted') {
    throw new Error(
      `[FAIL-FAST] Decrypto requires at least eight active keywords: pool holds ${result.poolSize} (includesAdultWords ${input.includesAdultWords})`,
    );
  }
  return result.snapshot;
}
