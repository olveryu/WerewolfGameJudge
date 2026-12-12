/** DrawGuess word dealing through the shared word draw; candidates come from drawguess_words only. */

import {
  DRAWGUESS_WORD_CHOICE_COUNT,
  type DrawGuessWordChoice,
} from '@game-judge/game-engine/games/drawguess/public';
import { z } from 'zod';

import { drawWords } from '../../platform/wordSupply/wordDraw';
import { loadActiveWordRows, recordSeenWordByText } from '../../platform/wordSupply/wordPool';
import { toPinyinInitials } from './pinyinInitials';

const poolWordRowSchema = z.strictObject({
  ordinal: z.int().positive(),
  word: z.string().min(1),
  status: z.enum(['active', 'disabled']),
});
type DrawGuessPoolWord = z.output<typeof poolWordRowSchema>;

export interface DealDrawGuessWordsInput {
  readonly db: D1Database;
  /** 本局已用题目（服务端权威 usedWords），出题时避开。 */
  readonly usedWords: readonly string[];
  /** 本桌真人账号；任一人玩过的题目排在没人玩过的之后。 */
  readonly participantUserIds: readonly string[];
  /** Room setting: adult-category words join the draw only when true. */
  readonly includesAdultWords: boolean;
}

/** 词库无可用题目：种子数据缺失或本局已把在架题目用完，需要人工介入。 */
class DrawGuessWordInventoryExhaustedError extends Error {
  constructor() {
    super('drawguess_words 词库无可用题目');
    this.name = 'DrawGuessWordInventoryExhaustedError';
  }
}

/**
 * Load active words by draw ordinal, minus the words this game already used.
 * The query filters on the ordinal alone: with a status predicate the planner
 * prefers the status index for multi-ordinal lookups and reads every active word.
 */
async function loadDrawGuessPoolWords(
  db: D1Database,
  ordinals: readonly number[],
  usedWords: ReadonlySet<string>,
): Promise<ReadonlyMap<number, DrawGuessPoolWord>> {
  return loadActiveWordRows({
    db,
    ordinals,
    usedWords,
    schema: poolWordRowSchema,
    query: (placeholders) =>
      `SELECT draw_ordinal AS ordinal, word, status FROM drawguess_words
       WHERE draw_ordinal IN (${placeholders})`,
  });
}

/**
 * 随机取 {@link DRAWGUESS_WORD_CHOICE_COUNT} 个在架候选题目：优先本桌没人玩过的，
 * 不够时用玩过的补足，本局已用的始终避开。候选只是给画手看的选项，不记入已见；
 * 画手选定的那一个由 {@link recordDrawGuessWordSeen} 记录。
 *
 * @throws {DrawGuessWordInventoryExhaustedError} 词库无可用题目时抛出，effect 重试。
 */
export async function dealDrawGuessWords(
  input: DealDrawGuessWordsInput,
): Promise<DrawGuessWordChoice[]> {
  const usedWords = new Set(input.usedWords);
  const result = await drawWords({
    db: input.db,
    pool: 'drawguess',
    includesAdultWords: input.includesAdultWords,
    participantUserIds: input.participantUserIds,
    count: DRAWGUESS_WORD_CHOICE_COUNT,
    seenPolicy: 'preferUnseen',
    loadItems: (ordinals) => loadDrawGuessPoolWords(input.db, ordinals, usedWords),
  });
  if (result.kind === 'exhausted') throw new DrawGuessWordInventoryExhaustedError();
  return result.picks.map((pick) => ({
    word: pick.item.word,
    pinyinInitials: toPinyinInitials(pick.item.word),
  }));
}

export interface RecordDrawGuessWordSeenInput {
  readonly db: D1Database;
  /** 画手选定、全桌实际玩到的题目。 */
  readonly word: string;
  readonly participantUserIds: readonly string[];
}

/** 把本回合实际玩到的题目记入全桌真人的已见记录；重复投递不产生变化。 */
export async function recordDrawGuessWordSeen(input: RecordDrawGuessWordSeenInput): Promise<void> {
  await recordSeenWordByText({
    db: input.db,
    pool: 'drawguess',
    word: input.word,
    participantUserIds: input.participantUserIds,
    query: 'SELECT draw_ordinal AS ordinal FROM drawguess_words WHERE word = ?',
  });
}
