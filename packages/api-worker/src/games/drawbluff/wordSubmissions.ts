import { requireWordCategory } from '../../platform/wordSupply/categories';
import {
  SUBMISSION_PUBLICATION_GATE,
  type WordSubmissionAdapter,
} from '../../platform/wordSupply/submissionAdapter';
import { getDrawbluffWordId, parseDrawbluffPrompt } from './promptText';
import {
  DRAWBLUFF_WORD_BATCH_LIMIT,
  DRAWBLUFF_WORD_REVIEW_VERSION,
  drawbluffCandidateSchema,
  isDrawbluffReviewAccepted,
  parseDrawbluffCandidates,
} from './wordEditorial';
import { createDrawbluffWordProvider, DRAWBLUFF_WORD_MODEL } from './wordProvider';

export const drawbluffWordSubmissionAdapter: WordSubmissionAdapter = {
  game: 'drawbluff',
  inputSchema: drawbluffCandidateSchema,
  model: DRAWBLUFF_WORD_MODEL,
  reviewVersion: DRAWBLUFF_WORD_REVIEW_VERSION,
  reviewBatchLimit: DRAWBLUFF_WORD_BATCH_LIMIT,
  inventoryExistsSql: 'EXISTS (SELECT 1 FROM drawbluff_words WHERE id = item.identity)',
  async normalize(value) {
    const input = drawbluffCandidateSchema.parse(value);
    const [candidate] = parseDrawbluffCandidates({ candidates: [input] }, input.category);
    if (candidate === undefined) throw new Error('Drawbluff candidate was not normalized');
    return {
      identity: await getDrawbluffWordId(candidate.word),
      title: candidate.word,
      category: candidate.category,
      content: candidate,
    };
  },
  async review(env, contents, context) {
    const candidates = contents.map((content) => drawbluffCandidateSchema.parse(content));
    const first = candidates[0];
    if (first === undefined) throw new Error('Cannot review an empty Drawbluff submission group');
    if (candidates.some((candidate) => candidate.category !== first.category))
      throw new Error('Drawbluff review candidates must share one category');
    const category = await requireWordCategory(env.DB, 'drawbluff', first.category);
    const reviews = await createDrawbluffWordProvider(env.GEMINI_API_KEY).reviewBatch(
      category,
      candidates,
      context,
    );
    return reviews.map((review, index) => {
      const candidate = candidates[index];
      if (candidate === undefined) throw new Error('Drawbluff review result lacks its candidate');
      return {
        review: {
          passed: isDrawbluffReviewAccepted(review),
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
    const candidate = drawbluffCandidateSchema.parse(
      publication.approvalReason !== null ? publication.content : publication.verifiedContent,
    );
    return [
      db
        .prepare(
          `INSERT INTO drawbluff_words (id, word, category, status, created_at)
           SELECT ?, ?, ?, 'active', ? WHERE ${SUBMISSION_PUBLICATION_GATE}`,
        )
        .bind(
          publication.identity,
          // Items stored before display text kept full-width punctuation publish converted too.
          parseDrawbluffPrompt(candidate.word).text,
          candidate.category,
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
          `UPDATE drawbluff_words SET status = 'disabled', disabled_at = ?
           WHERE id = ? AND ${SUBMISSION_PUBLICATION_GATE}`,
        )
        .bind(publication.now, publication.identity, publication.itemId, publication.actionId),
    ];
  },
};
