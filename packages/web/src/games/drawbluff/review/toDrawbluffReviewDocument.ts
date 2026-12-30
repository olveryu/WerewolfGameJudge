import {
  DRAWBLUFF_GAME_TYPE,
  DRAWBLUFF_POINTS,
  type DrawbluffView,
  getDrawbluffViewModel,
} from '@game-judge/game-engine/games/drawbluff/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import landscape from '@/assets/game-art/drawbluff.webp';
import {
  countDrawingReactions,
  drawingReceipts,
  EMPTY_DRAWING_REACTION_COUNTS,
  formatDrawingReactions,
} from '@/features/drawing/model/drawingReactions';
import { rosterSeatPlayer } from '@/features/room/model/createRoomSeatDataSource';
import { formatRankingScore } from '@/features/room/model/rankByScore';
import { rankingAvatarForPlayer } from '@/features/room/model/rankingAvatar';
import type {
  ReviewGroup,
  ReviewGroupRow,
  ReviewImageLoadResult,
  RoomReviewDocument,
  RoomReviewPage,
} from '@/features/room/review/types';

import { rankDrawbluffTotals } from '../model/drawbluffRanking';
import { requireSeatPlayer } from '../model/drawbluffSeats';
import {
  completedPictureAnswers,
  type DrawbluffPerson,
  type DrawbluffRevealModel,
} from '../room/stage/drawbluffRevealModel';

function answerGroups({ truth, picked, unpicked }: DrawbluffRevealModel): ReviewGroup[] {
  function answer(
    text: string,
    author: DrawbluffPerson,
    voters: readonly DrawbluffPerson[],
    real: boolean,
  ): ReviewGroup {
    const tone: 'good' | 'evil' = real ? 'good' : 'evil';
    function participant(player: DrawbluffPerson, label: string, points?: string): ReviewGroupRow {
      return {
        isDimmed: false,
        cells: [
          { kind: 'text', tone: 'muted', text: label },
          { kind: 'seat', seat: player.seat, avatar: player.avatar, tone: 'neutral' },
          { kind: 'text', tone: 'neutral', text: player.displayName },
          ...(points ? [{ kind: 'tag' as const, text: points, tone }] : []),
        ],
      };
    }
    return {
      title: text,
      railTone: tone,
      tag: { text: real ? '真题' : '假答案', tone },
      rows: [
        participant(
          author,
          real ? '画手' : '作者',
          voters.length
            ? `每票 +${real ? DRAWBLUFF_POINTS.artist : DRAWBLUFF_POINTS.bluff}`
            : undefined,
        ),
        ...voters.map((player) =>
          participant(
            player,
            real ? '猜中' : '骗到',
            real ? `基础 +${DRAWBLUFF_POINTS.correct}` : undefined,
          ),
        ),
      ],
      footnote: voters.length ? null : real ? '无人猜中' : '没人选',
    };
  }
  return [
    answer(truth.text, truth.artist, truth.guessers, true),
    ...picked.map((fake) => answer(fake.text, fake.author, fake.fooled, false)),
    ...unpicked.map((fake) => answer(fake.text, fake.author, [], false)),
  ];
}

/** One ranked cover followed by the completed pictures in play order. */
export function toDrawbluffReviewDocument(input: {
  readonly state: DrawbluffView;
  readonly roomCode: string;
  readonly loadDrawing: (entryId: string, signal: AbortSignal) => Promise<ReviewImageLoadResult>;
}): RoomReviewDocument {
  const { state, roomCode, loadDrawing } = input;
  const match = state.match;
  if (state.phase.kind !== 'ended' || match === null || match.stage !== 'ended')
    throw new Error('[FAIL-FAST] Drawbluff review requires a finished game');
  const view = getDrawbluffViewModel(state, null);
  const standings = rankDrawbluffTotals('drawbluff:final', match);
  const people = new Map(
    standings.map(({ seat }) => {
      const occupant = state.roster[seat];
      if (!occupant) throw new Error(`[FAIL-FAST] Missing Drawbluff review seat ${seat}`);
      return [
        seat,
        {
          seat,
          displayName: requireSeatPlayer(view, seat),
          avatar: rankingAvatarForPlayer(rosterSeatPlayer(occupant, seat)),
        },
      ] as const;
    }),
  );
  const person = (seat: number) => {
    const player = people.get(seat);
    if (!player) throw new Error(`[FAIL-FAST] Unknown Drawbluff participant ${seat}`);
    return player;
  };
  const { byArtist, total } = drawingReceipts(match.history);
  const ranking: RoomReviewPage = {
    key: 'standings',
    label: '最终排名',
    blocks: [
      {
        kind: 'hero',
        illustration: landscape,
        headline: [{ kind: 'text', text: '本局结束' }],
        tone: 'neutral',
        stamps: [],
        byline: `共 ${match.history.length} 幅画作`,
      },
      {
        kind: 'scoreboard',
        rows: standings.map((item) => ({
          rank: item.rank,
          seat: item.seat,
          name: person(item.seat).displayName,
          avatar: person(item.seat).avatar,
          scoreText: formatRankingScore(item.total),
          detail: `本局收到：${formatDrawingReactions(byArtist.get(item.seat) ?? EMPTY_DRAWING_REACTION_COUNTS)}`,
          tag: null,
        })),
      },
      { kind: 'facts', items: [{ label: '全局互动', value: formatDrawingReactions(total) }] },
    ],
  };
  const pages: RoomReviewPage[] = match.history.map((picture, index) => {
    const answers = completedPictureAnswers(picture, index, person);
    if (answers.truth.text !== picture.prompt)
      throw new Error(`[FAIL-FAST] Drawbluff picture ${index} truth does not match its prompt`);
    const artistName = `${formatSeat(picture.artistSeat)} ${answers.truth.artist.displayName}`;
    return {
      key: `picture-${index}`,
      label: `第 ${index + 1} 幅`,
      blocks: [
        {
          kind: 'image',
          assetId: picture.entryId,
          caption: `${artistName}的画`,
          aspectRatio: 4 / 3,
          load: (signal) => loadDrawing(picture.entryId, signal),
        },
        {
          kind: 'facts',
          items: [
            {
              label: '本幅收到',
              value: formatDrawingReactions(
                countDrawingReactions(Object.values(picture.reactions)),
              ),
            },
          ],
        },
        {
          kind: 'groups',
          groups: answerGroups(answers),
        },
      ],
    };
  });
  return {
    presentation: 'journal',
    roundKey: `game-${state.gameSequence}`,
    kicker: `第 ${state.gameSequence} 局 · 终局`,
    fileStem: `${DRAWBLUFF_GAME_TYPE}-${roomCode}-${state.gameSequence}`,
    pages: [ranking, ...pages],
  };
}
