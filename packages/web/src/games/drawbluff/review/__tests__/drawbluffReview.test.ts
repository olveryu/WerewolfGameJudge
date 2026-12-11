import { projectDrawbluffStateForUser } from '@game-judge/game-engine/games/drawbluff/public';

import {
  buildDrawbluffTestLobby,
  endDrawbluffTestGame,
  startDrawbluffTestGame,
} from '@/test-utils/drawbluffState';
import { viewerFor } from '@/test-utils/roomViewer';

import { drawbluffReview } from '../drawbluffReview';
import { toDrawbluffReviewDocument } from '../toDrawbluffReviewDocument';

const loadDrawing = async () => ({
  kind: 'loaded' as const,
  dataUri: 'data:image/png;base64,AA==',
});
const ended = () => endDrawbluffTestGame(startDrawbluffTestGame(buildDrawbluffTestLobby()));

describe('Drawbluff review', () => {
  it('presents the actual tied standings and every finished picture', () => {
    const state = projectDrawbluffStateForUser(ended(), 'host');
    const review = toDrawbluffReviewDocument({ state, roomCode: '1234', loadDrawing });
    expect(review.pages).toHaveLength(5);
    expect(review.pages[0]?.blocks[1]).toMatchObject({
      kind: 'scoreboard',
      rows: [
        { seat: 0, rank: 1 },
        { seat: 1, rank: 1 },
        { seat: 2, rank: 1 },
        { seat: 3, rank: 1 },
      ],
    });
    expect(review.pages[1]?.blocks[1]).toMatchObject({
      kind: 'facts',
      items: [
        { label: '题目', value: '第1轮题目0' },
        { label: '画手', value: '1号 房主' },
      ],
    });
    const timeline = review.pages[1]?.blocks[2];
    if (timeline?.kind !== 'timeline') throw new Error('Missing picture timeline');
    const text = timeline.steps.flatMap((step) =>
      step.lines.flatMap((line) =>
        line.flatMap((item) => (item.kind === 'text' ? [item.text] : [])),
      ),
    );
    expect(text).toContain('「假答案1」由 2号 小明 编写');
  });

  it('fails fast for a game that has not ended', () => {
    const state = projectDrawbluffStateForUser(
      startDrawbluffTestGame(buildDrawbluffTestLobby()),
      'host',
    );
    expect(() => toDrawbluffReviewDocument({ state, roomCode: '1234', loadDrawing })).toThrow(
      '[FAIL-FAST]',
    );
  });

  it.each(['host', 'seated', 'spectator'] as const)(
    'offers a finished review to %s',
    (audience) => {
      const state = projectDrawbluffStateForUser(ended(), 'host');
      const result = drawbluffReview.resolve({
        state,
        viewer: viewerFor(audience),
        roomCode: '1234',
      });
      expect(result).toMatchObject({
        kind: 'available',
        sharing: { isAllowed: true },
        confirmation: null,
      });
    },
  );
});
