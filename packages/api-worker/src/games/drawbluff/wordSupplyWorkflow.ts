import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { z } from 'zod';

import type { Env } from '../../env';
import { storeSupplySubmissions } from '../../features/wordSubmissions/ingestion';
import { listWordCategories } from '../../platform/wordSupply/categories';
import {
  runWordSupplyWorkflow,
  type WordSupplyParams,
} from '../../platform/wordSupply/wordSupplyWorkflow';
import { parseDrawbluffCandidates } from './wordEditorial';
import { createDrawbluffWordProvider, DRAWBLUFF_WORD_MODEL } from './wordProvider';
import { failDrawbluffWordPack, reserveDrawbluffWordPack } from './wordPublication';

const historySchema = z.array(z.strictObject({ word: z.string() }));
const GENERATION_HISTORY_LIMIT = 400;

export class DrawbluffWordSupplyWorkflow extends WorkflowEntrypoint<Env, WordSupplyParams> {
  async run(event: WorkflowEvent<WordSupplyParams>, step: WorkflowStep) {
    return runWordSupplyWorkflow(this.env, event.payload, step, {
      game: 'drawbluff',
      gameLabel: 'drawbluff',
      isEnabled: (env) => env.DRAWBLUFF_WORD_SUPPLY_ENABLED === 'true',
      model: DRAWBLUFF_WORD_MODEL,
      packsTable: 'drawbluff_word_packs',
      loadHistory: async (db, category) => {
        const rows = await db
          .prepare(
            `SELECT word FROM drawbluff_words WHERE category = ?
             ORDER BY created_at DESC, word LIMIT ?`,
          )
          .bind(category, GENERATION_HISTORY_LIMIT)
          .all();
        const categories = await listWordCategories(db, 'drawbluff');
        return {
          words: historySchema.parse(rows.results).map(({ word }) => word),
          categoryNames: categories.map(({ name }) => name),
        };
      },
      createProvider: createDrawbluffWordProvider,
      parseCandidates: parseDrawbluffCandidates,
      toSubmissionItems: (pack, candidates) =>
        candidates.map((candidate, index) => ({
          clientItemId: `${pack.id}:${index}`,
          content: { ...candidate },
        })),
      storeSubmissions: async (db, batchId, items) => {
        const batch = await storeSupplySubmissions(db, 'drawbluff', batchId, items);
        return batch.items.length;
      },
      publication: { reserve: reserveDrawbluffWordPack, fail: failDrawbluffWordPack },
    });
  }
}
