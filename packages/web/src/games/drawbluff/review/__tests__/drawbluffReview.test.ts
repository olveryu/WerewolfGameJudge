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
    expect(review.pages[0]?.blocks[0]).toMatchObject({
      kind: 'drawingStandings',
      rows: [
        { seat: 0, rank: 1 },
        { seat: 1, rank: 1 },
        { seat: 2, rank: 1 },
        { seat: 3, rank: 1 },
      ],
    });
    expect(review.pages[1]?.blocks[1]).toMatchObject({
      kind: 'drawingResult',
      counts: { flower: 0, egg: 0, tomato: 0 },
      result: {
        kind: 'ballot',
        word: '第1轮题目0',
        artistPoints: 3000,
        base: 1000,
        correct: [
          { seat: 1, displayName: '小明', bonus: 0 },
          { seat: 2, bonus: 0 },
          { seat: 3, bonus: 0 },
        ],
        picked: [],
        unpicked: [1, 2, 3].map(() => ({ authors: [{}] })),
      },
    });
    const first = review.pages[1]?.blocks[1];
    if (first?.kind !== 'drawingResult' || first.result.kind !== 'ballot')
      throw new Error('Missing first ballot');
    expect(
      first.result.unpicked.flatMap((fake) => fake.authors.map((person) => person.seat)).sort(),
    ).toEqual([1, 2, 3]);
    const next = review.pages[2]?.blocks[1];
    if (next?.kind !== 'drawingResult') throw new Error('Missing next picture');
    expect(next.result.correct).toContainEqual(expect.objectContaining({ seat: 2, bonus: 250 }));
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
