import { z } from 'zod';

import { drawWords } from '../../platform/wordSupply/wordDraw';
import { loadActiveWordRows, recordSeenWordByText } from '../../platform/wordSupply/wordPool';

const rowSchema = z.strictObject({
  ordinal: z.int().positive(),
  word: z.string().min(1),
  status: z.enum(['active', 'disabled']),
});

export class DrawbluffWordInventoryExhaustedError extends Error {
  constructor(
    readonly count: number,
    readonly drawnCount: number,
    readonly poolSize: number | null,
  ) {
    super(`Drawbluff word inventory cannot supply ${count} distinct unused prompts`);
    this.name = 'DrawbluffWordInventoryExhaustedError';
  }
}

export async function dealDrawbluffWords(input: {
  readonly db: D1Database;
  readonly participantUserIds: readonly string[];
  readonly usedWords: readonly string[];
  readonly count: number;
  /** Room setting: adult-category words join the draw only when true. */
  readonly includesAdultWords: boolean;
}): Promise<readonly string[]> {
  const used = new Set(input.usedWords);
  const result = await drawWords({
    db: input.db,
    pool: 'drawbluff',
    includesAdultWords: input.includesAdultWords,
    participantUserIds: input.participantUserIds,
    count: input.count,
    seenPolicy: 'preferUnseen',
    loadItems: (ordinals) =>
      loadActiveWordRows({
        db: input.db,
        ordinals,
        usedWords: used,
        schema: rowSchema,
        query: (placeholders) =>
          `SELECT draw_ordinal AS ordinal, word, status FROM drawbluff_words
           WHERE draw_ordinal IN (${placeholders})`,
      }),
  });
  if (result.kind === 'exhausted')
    throw new DrawbluffWordInventoryExhaustedError(input.count, 0, result.poolSize);
  if (result.picks.length !== input.count)
    throw new DrawbluffWordInventoryExhaustedError(input.count, result.picks.length, null);
  return result.picks.map((pick) => pick.item.word);
}

export async function recordDrawbluffWordSeen(input: {
  readonly db: D1Database;
  readonly word: string;
  readonly participantUserIds: readonly string[];
}): Promise<void> {
  await recordSeenWordByText({
    db: input.db,
    pool: 'drawbluff',
    word: input.word,
    participantUserIds: input.participantUserIds,
    query: 'SELECT draw_ordinal AS ordinal FROM drawbluff_words WHERE word = ?',
  });
}
