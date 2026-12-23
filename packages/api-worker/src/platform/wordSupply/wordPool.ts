import { z } from 'zod';

import { drawWords, recordSeenWords } from './wordDraw';

type ActiveWordRow = {
  readonly ordinal: number;
  readonly word: string;
  readonly status: 'active' | 'disabled';
};

const activeWordSchema = z.strictObject({
  ordinal: z.int().positive(),
  word: z.string().min(1),
  status: z.enum(['active', 'disabled']),
});

export function drawPromptWords(input: {
  readonly db: D1Database;
  readonly pool: 'drawguess' | 'drawbluff';
  readonly participantUserIds: readonly string[];
  readonly count: number;
  readonly includesAdultWords: boolean;
  readonly usedWords: readonly string[];
}) {
  const { usedWords, ...draw } = input;
  const used = new Set(usedWords);
  return drawWords({
    ...draw,
    seenPolicy: 'preferUnseen',
    loadItems: (ordinals) =>
      loadActiveWordRows({
        db: input.db,
        ordinals,
        usedWords: used,
        schema: activeWordSchema,
        query: (placeholders) =>
          input.pool === 'drawguess'
            ? `SELECT draw_ordinal AS ordinal, word, status FROM drawguess_words WHERE draw_ordinal IN (${placeholders})`
            : `SELECT draw_ordinal AS ordinal, word, status FROM drawbluff_words WHERE draw_ordinal IN (${placeholders})`,
      }),
  });
}

export async function loadActiveWordRows<T extends ActiveWordRow>(input: {
  readonly db: D1Database;
  readonly ordinals: readonly number[];
  readonly usedWords: ReadonlySet<string>;
  readonly query: (placeholders: string) => string;
  readonly schema: z.ZodType<T>;
}): Promise<ReadonlyMap<number, T>> {
  const placeholders = input.ordinals.map(() => '?').join(', ');
  const result = await input.db
    .prepare(input.query(placeholders))
    .bind(...input.ordinals)
    .all();
  return new Map(
    z
      .array(input.schema)
      .parse(result.results)
      .filter((row) => row.status === 'active' && !input.usedWords.has(row.word))
      .map((row) => [row.ordinal, row]),
  );
}

export async function recordSeenWordByText(input: {
  readonly db: D1Database;
  readonly pool: 'drawguess' | 'drawbluff';
  readonly word: string;
  readonly participantUserIds: readonly string[];
  readonly query: string;
}): Promise<void> {
  const result = await input.db.prepare(input.query).bind(input.word).all();
  const ordinal = z
    .array(z.strictObject({ ordinal: z.int().positive().nullable() }))
    .parse(result.results)[0]?.ordinal;
  if (ordinal === undefined || ordinal === null) return;
  await recordSeenWords({
    db: input.db,
    pool: input.pool,
    userIds: input.participantUserIds,
    ordinals: [ordinal],
  });
}
