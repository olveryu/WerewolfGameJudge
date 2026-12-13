/** External DrawGuess editorial material reuses the game's canonical identity and review rubric. */
import { AiOutputValidationError } from '../../platform/ai/aiError';
import { requireWordCategory } from '../../platform/wordSupply/categories';
import {
  SUBMISSION_PUBLICATION_GATE,
  type WordSubmissionAdapter,
} from '../../platform/wordSupply/submissionAdapter';
import { DrawGuessPinyinInitialsError, toPinyinInitials } from './pinyinInitials';
import {
  DRAWGUESS_WORD_BATCH_LIMIT,
  DRAWGUESS_WORD_REVIEW_VERSION,
  drawGuessCandidateSchema,
  getDrawGuessWordId,
  isDrawGuessReviewAccepted,
  parseDrawGuessCandidates,
} from './wordEditorial';
import { createDrawGuessWordProvider, DRAWGUESS_WORD_MODEL } from './wordProvider';

const PINYIN_FAILURE_CODES = {
  countMismatch: 'pinyinInitialsMismatch',
  invalidCharacter: 'invalidPinyinInitials',
} as const;

/**
 * A word whose hint cannot be derived is one invalid submission item, like any other content
 * rule; translating the type here keeps ingestion's per-item rejection unchanged.
 */
function assertPinyinInitialsDerivable(word: string): void {
  try {
    toPinyinInitials(word);
  } catch (error) {
    if (!(error instanceof DrawGuessPinyinInitialsError)) throw error;
    throw new AiOutputValidationError(PINYIN_FAILURE_CODES[error.reason], error.message);
  }
}

export const drawGuessSubmissionAdapter: WordSubmissionAdapter = {
  game: 'drawguess',
  inputSchema: drawGuessCandidateSchema,
  model: DRAWGUESS_WORD_MODEL,
  reviewVersion: DRAWGUESS_WORD_REVIEW_VERSION,
  reviewBatchLimit: DRAWGUESS_WORD_BATCH_LIMIT,
  inventoryExistsSql: 'EXISTS (SELECT 1 FROM drawguess_words WHERE id = item.identity)',
  async normalize(value) {
    const input = drawGuessCandidateSchema.parse(value);
    const [candidate] = parseDrawGuessCandidates({ candidates: [input] }, input.category);
    if (candidate === undefined) throw new Error('DrawGuess candidate was not normalized');
    assertPinyinInitialsDerivable(candidate.word);
    return {
      identity: await getDrawGuessWordId(candidate.word),
      title: candidate.word,
      category: candidate.category,
      content: candidate,
    };
  },
  async review(env, contents, context) {
    const candidates = contents.map((content) => drawGuessCandidateSchema.parse(content));
    const first = candidates[0];
    if (first === undefined) throw new Error('Cannot review an empty DrawGuess submission group');
    const category = await requireWordCategory(env.DB, 'drawguess', first.category);
    const reviews = await createDrawGuessWordProvider(env.GEMINI_API_KEY).reviewBatch(
      category,
      candidates,
      context,
    );
    return reviews.map((review, index) => {
      const candidate = candidates[index];
      if (candidate === undefined) throw new Error('DrawGuess review result lacks its candidate');
      return {
        review: {
          passed: isDrawGuessReviewAccepted(review),
          canOverride: true,
          reason: review.reason,
          checks: review.qualityChecks,
          details: {},
        },
        verifiedContent: candidate,
      };
    });
  },
  publish(db, publication) {
    const candidate = drawGuessCandidateSchema.parse(
      publication.approvalReason !== null ? publication.content : publication.verifiedContent,
    );
    return [
      db
        .prepare(
          `INSERT INTO drawguess_words
        (id, word, category, difficulty, status, created_at, disabled_at)
        SELECT ?, ?, ?, ?, 'active', ?, NULL WHERE ${SUBMISSION_PUBLICATION_GATE}`,
        )
        .bind(
          publication.identity,
          candidate.word,
          candidate.category,
          candidate.difficulty,
          publication.now,
          publication.itemId,
          publication.actionId,
        ),
    ];
  },
  unpublish(db, publication) {
    return [
      db
        .prepare(
          `UPDATE drawguess_words SET status = 'disabled', disabled_at = ?
        WHERE id = ? AND ${SUBMISSION_PUBLICATION_GATE}`,
        )
        .bind(publication.now, publication.identity, publication.itemId, publication.actionId),
    ];
  },
};
