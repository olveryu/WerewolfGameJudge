import {
  type WordCategoryId,
  wordCategoryIdSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { z } from 'zod';

import {
  createWordPackId,
  failWordPack,
  insertReservedWordPack,
} from '../../platform/wordSupply/wordPackLedger';
import { DRAWBLUFF_WORD_PROMPT_VERSION, DRAWBLUFF_WORD_REVIEW_VERSION } from './wordEditorial';
import { DRAWBLUFF_WORD_MODEL } from './wordProvider';

const packSchema = z.strictObject({
  id: z.string(),
  category: wordCategoryIdSchema,
  request_token: z.string(),
});
export type DrawbluffWordPack = z.output<typeof packSchema>;

export async function reserveDrawbluffWordPack(
  db: D1Database,
  day: string,
  runId: string,
  category: WordCategoryId,
): Promise<DrawbluffWordPack | null> {
  z.iso.date().parse(day);
  z.string().min(1).max(64).parse(runId);
  const row = await insertReservedWordPack(db, {
    packsTable: 'drawbluff_word_packs',
    packId: createWordPackId(day, runId),
    categorySql: 'SELECT ?',
    categoryBinds: [category],
    model: DRAWBLUFF_WORD_MODEL,
    promptVersion: DRAWBLUFF_WORD_PROMPT_VERSION,
    reviewVersion: DRAWBLUFF_WORD_REVIEW_VERSION,
  });
  return row === null ? null : packSchema.parse(row);
}

export async function failDrawbluffWordPack(
  db: D1Database,
  pack: DrawbluffWordPack,
  reason: string,
): Promise<void> {
  await failWordPack(db, 'drawbluff_word_packs', pack, reason);
}
