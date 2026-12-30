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
      items: [{ label: '本幅收到', value: '鲜花 0 · 鸡蛋 0 · 番茄 0' }],
    });
    const answers = review.pages[1]?.blocks[2];
    if (answers?.kind !== 'groups') throw new Error('Missing picture answers');
    expect(answers.groups).toHaveLength(4);
    expect(answers.groups[0]).toMatchObject({
      title: '第1轮题目0',
      tag: { text: '真题' },
      footnote: null,
    });
    expect(answers.groups[0]?.rows.slice(0, 2)).toMatchObject([
      {
        cells: [
          { text: '画手' },
          { seat: 0, avatar: { seed: 'host' } },
          { text: '房主' },
          { text: '每票 +1000' },
        ],
      },
      { cells: [{ text: '猜中' }, { seat: 1 }, { text: '小明' }, { text: '基础 +1000' }] },
    ]);
    expect(answers.groups.find((group) => group.title === '假答案1')).toMatchObject({
      tag: { text: '假答案' },
      rows: [{ cells: [{ text: '作者' }, { seat: 1 }, { text: '小明' }] }],
      footnote: '没人选',
    });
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
