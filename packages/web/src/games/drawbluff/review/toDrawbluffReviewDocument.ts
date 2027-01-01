import {
  DRAWBLUFF_GAME_TYPE,
  type DrawbluffView,
} from '@game-judge/game-engine/games/drawbluff/public';

import {
  countDrawingReactions,
  drawingReceipts,
  EMPTY_DRAWING_REACTION_COUNTS,
} from '@/features/drawing/model/drawingReactions';
import { reviewParticipant } from '@/features/room/review/reviewParticipant';
import type {
  ReviewImageLoadResult,
  RoomReviewDocument,
  RoomReviewPage,
} from '@/features/room/review/types';

import { rankDrawbluffTotals } from '../model/drawbluffRanking';
import { completedPictureAnswers, drawbluffResult } from '../room/stage/drawbluffRevealModel';

export function toDrawbluffReviewDocument(input: {
  readonly state: DrawbluffView;
  readonly roomCode: string;
  readonly loadDrawing: (entryId: string, signal: AbortSignal) => Promise<ReviewImageLoadResult>;
}): RoomReviewDocument {
  const { state, roomCode, loadDrawing } = input;
  const match = state.match;
  if (state.phase.kind !== 'ended' || match === null || match.stage !== 'ended')
    throw new Error('[FAIL-FAST] Drawbluff review requires a finished game');
  const person = (seat: number) => {
    const { name, avatar } = reviewParticipant(state.roster[seat], seat, 'Drawbluff');
    return { seat, displayName: name, avatar };
  };
  const { byArtist, total } = drawingReceipts(match.history);
  const ranking: RoomReviewPage = {
    key: 'standings',
    label: '最终排名',
    blocks: [
      {
        kind: 'drawingStandings',
        counts: total,
        rows: rankDrawbluffTotals('drawbluff:final', match).map((row) => ({
          ...row,
          ...person(row.seat),
          received: byArtist.get(row.seat) ?? EMPTY_DRAWING_REACTION_COUNTS,
        })),
      },
    ],
  };
  let roundStart = 0;
  const pages = match.history.map((picture, index): RoomReviewPage => {
    if (match.history[index - 1]?.round !== picture.round) roundStart = index;
    const answers = completedPictureAnswers(picture, index, person);
    if (answers.truth.text !== picture.prompt)
      throw new Error(`[FAIL-FAST] Drawbluff picture ${index} truth does not match its prompt`);
    const label =
      match.rounds === 1
        ? `第 ${index + 1} 幅`
        : `第 ${picture.round} 轮 · 第 ${index - roundStart + 1} 幅`;
    return {
      key: `picture-${index}`,
      label,
      blocks: [
        {
          kind: 'image',
          assetId: picture.entryId,
          credit: { label, artist: answers.truth.artist },
          caption: `${label} · ${answers.truth.artist.displayName} 作画`,
          ...(picture.hasReplay ? { replay: { game: 'drawbluff' as const, roomCode } } : {}),
          aspectRatio: 4 / 3,
          load: (signal) => loadDrawing(picture.entryId, signal),
        },
        {
          kind: 'drawingResult',
          result: drawbluffResult(answers, picture.gains),
          counts: countDrawingReactions(Object.values(picture.reactions)),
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
