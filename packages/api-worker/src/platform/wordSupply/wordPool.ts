import { z } from 'zod';

import { recordSeenWords } from './wordDraw';

type ActiveWordRow = {
  readonly ordinal: number;
  readonly word: string;
  readonly status: 'active' | 'disabled';
};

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
