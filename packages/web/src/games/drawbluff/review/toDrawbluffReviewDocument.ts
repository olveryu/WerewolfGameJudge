import {
  DRAWBLUFF_GAME_TYPE,
  type DrawbluffView,
  getDrawbluffViewModel,
} from '@game-judge/game-engine/games/drawbluff/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import { REVIEW_GENERATED_FOOTER } from '@/features/room/review/reviewCopy';
import type {
  ReviewImageLoadResult,
  RoomReviewDocument,
  RoomReviewPage,
} from '@/features/room/review/types';

export function toDrawbluffReviewDocument(input: {
  readonly state: DrawbluffView;
  readonly roomCode: string;
  readonly loadDrawing: (entryId: string, signal: AbortSignal) => Promise<ReviewImageLoadResult>;
}): RoomReviewDocument {
  const { state, roomCode, loadDrawing } = input;
  const match = state.match;
  if (state.phase.kind !== 'ended' || match === null || match.stage !== 'ended')
    throw new Error('[FAIL-FAST] Drawbluff review requires a finished game');
  const seats = getDrawbluffViewModel(state, null).seats;
  const name = (seat: number) => {
    const player = seats.find((item) => item.seat === seat);
    if (player === undefined) throw new Error(`Missing Drawbluff review seat ${seat}`);
    return player.displayName;
  };
  const seatName = (seat: number) => `${formatSeat(seat)} ${name(seat)}`;
  const standings = match.seats
    .map((seat) => {
      const score = match.scores[seat];
      if (score === undefined) throw new Error(`Missing Drawbluff review score ${seat}`);
      return { seat, score };
    })
    .sort((a, b) => b.score - a.score || a.seat - b.seat);
  const ranking: RoomReviewPage = {
    key: 'standings',
    label: '最终排名',
    blocks: [
      {
        kind: 'hero',
        headline: [{ kind: 'text', text: '本局结束' }],
        tone: 'neutral',
        stamps: [],
        byline: null,
      },
      {
        kind: 'scoreboard',
        rows: standings.map((item) => ({
          rank: standings.findIndex((entry) => entry.score === item.score) + 1,
          seat: item.seat,
          name: name(item.seat),
          scoreText: `${item.score} 分`,
          tag: null,
        })),
      },
    ],
  };
  const pages: RoomReviewPage[] = match.history.map((picture, index) => {
    const artistName = seatName(picture.artistSeat);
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
            { label: '题目', value: picture.prompt },
            { label: '画手', value: artistName },
          ],
        },
        {
          kind: 'timeline',
          steps: [
            ...picture.choices.flatMap((choice) =>
              choice.authorSeat === null
                ? []
                : [
                    {
                      title: null,
                      tone: 'neutral' as const,
                      lines: [
                        [
                          {
                            kind: 'text' as const,
                            text: `「${choice.text}」由 ${seatName(choice.authorSeat)} 编写`,
                            tone: 'neutral' as const,
                          },
                        ],
                      ],
                    },
                  ],
            ),
            ...picture.votes.map((vote) => {
              const choice = picture.choices.find((item) => item.id === vote.optionId);
              if (choice === undefined) throw new Error('Drawbluff review vote has no choice');
              return {
                title: null,
                tone: choice.authorSeat === null ? ('good' as const) : ('neutral' as const),
                lines: [
                  [
                    {
                      kind: 'text' as const,
                      text: `${seatName(vote.seat)}：${choice.text}`,
                      tone: 'neutral' as const,
                    },
                  ],
                ],
              };
            }),
          ],
        },
      ],
    };
  });
  return {
    roundKey: `game-${state.gameSequence}`,
    kicker: `🎮 第 ${state.gameSequence} 局 · 终局`,
    fileStem: `${DRAWBLUFF_GAME_TYPE}-${roomCode}-${state.gameSequence}`,
    footer: REVIEW_GENERATED_FOOTER,
    pages: [ranking, ...pages],
  };
}
