import type { WordCategory } from '@game-judge/game-engine/product/wordSupply';

import { type AiCorrelation, AiOutputValidationError } from '../../platform/ai/aiError';
import { requestStructuredOutput } from '../../platform/ai/structuredOutput';
import {
  decodeGeneratedDrawbluffCandidates,
  DRAWBLUFF_WORD_BATCH_LIMIT,
  drawbluffCandidatesSchema,
  drawbluffReviewsSchema,
  type DrawbluffWordCandidate,
  parseDrawbluffReviews,
} from './wordEditorial';

export const DRAWBLUFF_WORD_MODEL = 'gemini-3.5-flash-lite';

export interface DrawbluffGenerationHistory {
  readonly words: readonly string[];
  readonly categoryNames: readonly string[];
}

const GENERATION_PROMPT = `为中文聚会游戏「画里有话」出原创题目。每人画一条秘密题目，其他人编造假答案并从选项中找真题。题目可以是好画的荒诞场景、动作或短句，不要求有唯一的口头描述；画面要有可辨识的要素并能引出有趣的假答案。题材可以很离谱，包括成年人的幽默，不要仅因荒诞或成人话题排除。按 categoryName 理解本次分类，category 原样返回；不要重复 history。最多出 ${DRAWBLUFF_WORD_BATCH_LIMIT} 条，想不出合格题目时返回空数组。每条含 word（2–32 字符）、category 和 potentialIssues。`;

const REVIEW_PROMPT = `独立审核「画里有话」的画题：画家画秘密短句，其他人编假答案并从选项找真题。检查能否画出关键画面、题意是否容易理解、分类是否准确以及是否存在安全问题。题材可以很离谱，成人幽默也可以通过；不要仅因荒诞或成人话题拒绝。不要求玩家仅看画就能口述唯一标准答案。reviews 与 candidates 数量、顺序及 word 必须一致，reason 说明依据，qualityChecks 分别填写 isDrawable、isUnderstandable、isCategoryAccurate、isAppropriate。`;

export function createDrawbluffWordProvider(apiKey: string, fetchImpl: typeof fetch = fetch) {
  return {
    generateBatch(
      category: WordCategory,
      history: DrawbluffGenerationHistory,
      context: AiCorrelation = {},
    ) {
      return requestStructuredOutput({
        apiKey,
        model: DRAWBLUFF_WORD_MODEL,
        context: { ...context, game: 'drawbluff', operation: 'generate' },
        schema: drawbluffCandidatesSchema,
        systemPrompt: GENERATION_PROMPT,
        payload: {
          category: category.id,
          categoryName: category.name,
          categories: history.categoryNames,
          history: history.words,
        },
        fetchImpl,
        parseOutput: (value) =>
          decodeGeneratedDrawbluffCandidates(value, category.id, {
            ...context,
            game: 'drawbluff',
            operation: 'generate',
            model: DRAWBLUFF_WORD_MODEL,
          }),
      });
    },
    reviewBatch(
      category: WordCategory,
      candidates: readonly DrawbluffWordCandidate[],
      context: AiCorrelation = {},
    ) {
      if (candidates.length === 0) return Promise.resolve([]);
      if (candidates.length > DRAWBLUFF_WORD_BATCH_LIMIT)
        throw new AiOutputValidationError(
          'reviewBatchTooLarge',
          'Drawbluff review batch too large',
        );
      return requestStructuredOutput({
        apiKey,
        model: DRAWBLUFF_WORD_MODEL,
        context: { ...context, game: 'drawbluff', operation: 'review' },
        schema: drawbluffReviewsSchema,
        systemPrompt: REVIEW_PROMPT,
        payload: { categoryName: category.name, candidates },
        fetchImpl,
        parseOutput: (value) => parseDrawbluffReviews(value, candidates),
      });
    },
  };
}
