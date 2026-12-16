import { type Rng, secureRng } from '@game-judge/game-engine/platform/random';

import { type AiCorrelation, AiOutputValidationError } from '../../platform/ai/aiError';
import { requestStructuredOutput } from '../../platform/ai/structuredOutput';
import type { WordCategoryRecord } from '../../platform/wordSupply/categories';
import {
  decodeGeneratedDrawbluffCandidates,
  DRAWBLUFF_WORD_BATCH_LIMIT,
  drawbluffCandidatesSchema,
  drawbluffReviewsSchema,
  type DrawbluffWordCandidate,
  parseDrawbluffReviews,
  pickDrawbluffTargetLength,
} from './wordEditorial';

export const DRAWBLUFF_WORD_MODEL = 'gemini-3.5-flash-lite';

export interface DrawbluffGenerationHistory {
  readonly words: readonly string[];
  readonly categoryNames: readonly string[];
}

const GAME_RULES = `<game>
每位玩家拿到一条秘密题目，用简笔画把它画出来。其他玩家看画各编一个假答案，所有假答案和真题目混在一起，大家再从里面找出真题目。真题目要混在玩家随手打出来的假答案里不被一眼认出。
玩家是普通的中文朋友聚会成员，没有绘画功底。
</game>`;

const PROMPT_STANDARD = `<good_prompt>
好题目像朋友聚会时随手想出来的一句话，一看就想笑、想画、想编假答案：
1. 是动作、场景、状态、一句话或梗，画面里有人或东西在干点什么。不出单纯的名词、人名、物名，那是「你画我猜」的题。两三个字的短题也要本身是动作、梗或状态，例如「憋屁」「被门夹了」。
2. 有脑洞。荒诞、反转、尴尬、拟人、网络烂梗、屎尿屁都可以。
3. 口吻随意多变：第一人称、第三人称、旁白、对话都行，不套固定句式。
4. 成语、古诗词、课本典故不原样出，要以典故为核心换个角度写，例如「我是草船借箭上的小兵」「孔子被两小孩问住了」。
</good_prompt>

<avoid>
- AI 腔：工整对仗、四平八稳、像作文标题或广告语、堆形容词的句子，以及同一个句式反复出现。
- 看不出画面的纯抽象感受或评价。
- 歧视或侮辱性的内容。成人、色情和性相关、血腥暴力、赌博毒品的题材本身都可以。
</avoid>

<audience>
isAdult 为 true 的是成人分类，只出给打开了成人内容的房间：题目要够成人、够大胆。isAdult 为 false 的分类会出给所有房间，按分类名字正常出题。
</audience>`;

const GENERATION_PROMPT = `你为中文聚会游戏「画里有话」出题。

${GAME_RULES}

<input>
用户消息是一个 JSON：category 是本次唯一的分类 ID，输出时原样照抄；categoryName 是这个分类的名字，按名字理解出题范围；isAdult 表示是不是成人分类；categories 是全部分类的名字；history 是该分类已经出过的题目，里面的题目不要再出，也不要换个说法凑同一个梗；targetLength 是这条题目的字数范围（min 到 max，每个汉字、英文字母、标点各算一个字），题库要长短混着，所以这次必须落在这个范围里。
</input>

${PROMPT_STANDARD}

<output>
目标是 ${DRAWBLUFF_WORD_BATCH_LIMIT} 条题目，这也是上限。宁可少给，也不要用不够好的题目凑数；确实想不出合格的题目时返回空数组。
每个候选包含：
- word：字数在 targetLength 范围内。可以用英文字母（例如 WiFi、KTV、iPhone），不用阿拉伯数字，数字写成汉字。
- category：原样填写输入里的 category。
- potentialIssues：0 至 4 条，每条 2 至 180 字，如实写下这条题目可能的问题，例如哪部分难画、和 history 里哪条太像。没有问题就留空数组。
这些候选之后会由另一个审核环节独立检查，不要声称它们已经通过审核。
</output>`;

const REVIEW_PROMPT = `你是中文聚会游戏「画里有话」的题目审核员，逐条判断候选题目能不能进入题库。

${GAME_RULES}

下面是出题标准，审核时按同一标准判断：

${PROMPT_STANDARD}

<input>
用户消息是一个 JSON：categoryName 是本批题目的分类名字；isAdult 表示是不是成人分类；candidates 是待审核的题目。题目的长短由出题环节按整个题库分配，审核时不按单条的长短判断。
</input>

<output>
reviews 与 candidates 数量、顺序及 word 必须一致。不要求玩家只看画就能说出唯一的标准答案。每条填写：
- reason：2 至 180 字，说明判断依据。
- qualityChecks.isDrawable：关键画面能用简笔画画出来。
- qualityChecks.isUnderstandable：读一遍就明白说的是什么。
- qualityChecks.isCategoryAccurate：符合 categoryName 这个分类。
- qualityChecks.isAppropriate：没有歧视或侮辱性内容；成人、性、血腥暴力、赌博毒品题材本身不算不合适。
- qualityChecks.isPlayfulOriginalPrompt：是动作、场景、状态或梗，不是单纯的名词、人名、物名；不是原样的成语、诗句或典故；读起来像真人随手出的，有趣，没有 AI 腔。
</output>`;

export function createDrawbluffWordProvider(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  rng: Rng = secureRng,
) {
  return {
    generateBatch(
      category: WordCategoryRecord,
      history: DrawbluffGenerationHistory,
      context: AiCorrelation = {},
    ) {
      const targetLength = pickDrawbluffTargetLength(history.words, rng);
      return requestStructuredOutput({
        apiKey,
        model: DRAWBLUFF_WORD_MODEL,
        context: { ...context, game: 'drawbluff', operation: 'generate' },
        schema: drawbluffCandidatesSchema,
        systemPrompt: GENERATION_PROMPT,
        payload: {
          category: category.id,
          categoryName: category.name,
          isAdult: category.isAdult,
          categories: history.categoryNames,
          history: history.words,
          targetLength,
        },
        fetchImpl,
        parseOutput: (value) =>
          decodeGeneratedDrawbluffCandidates(value, category.id, targetLength, {
            ...context,
            game: 'drawbluff',
            operation: 'generate',
            model: DRAWBLUFF_WORD_MODEL,
          }),
      });
    },
    reviewBatch(
      category: WordCategoryRecord,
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
        payload: { categoryName: category.name, isAdult: category.isAdult, candidates },
        fetchImpl,
        parseOutput: (value) => parseDrawbluffReviews(value, candidates),
      });
    },
  };
}
