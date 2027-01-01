import {
  type DrawGuessView,
  getDrawGuessViewModel,
  isBotSeat,
} from '@game-judge/game-engine/games/drawguess/public';

import { EMPTY_DRAWING_REACTION_COUNTS } from '@/features/drawing/model/drawingReactions';
import { reviewParticipant } from '@/features/room/review/reviewParticipant';
import type {
  ReviewBlock,
  ReviewImageLoadResult,
  RoomReviewDocument,
  RoomReviewPage,
} from '@/features/room/review/types';

import { rankDrawGuessTotals } from '../model/drawGuessRanking';
import {
  countDrawGuessRoundReactionReceipts,
  drawGuessReceipts,
} from '../model/drawGuessReactionCounts';
import { DRAWGUESS_BOT_TAG, drawGuessResult } from '../model/drawGuessResults';

export type DrawGuessDrawingLoader = (
  entryId: string,
  signal: AbortSignal,
) => Promise<ReviewImageLoadResult>;

export function toDrawGuessReviewDocument(input: {
  readonly state: DrawGuessView;
  readonly roomCode: string;
  readonly loadDrawing: DrawGuessDrawingLoader;
}): RoomReviewDocument {
  const { state, roomCode, loadDrawing } = input;
  const { phase } = state;
  if (phase.kind !== 'ended')
    throw new Error(`[FAIL-FAST] DrawGuess review built during ${phase.kind}`);
  const person = (seat: number) => {
    const { name, avatar } = reviewParticipant(state.roster[seat], seat, 'DrawGuess');
    return { seat, displayName: name, avatar };
  };
  const { byArtist, total } = drawGuessReceipts(state.turnHistory);
  const ranked = rankDrawGuessTotals(
    getDrawGuessViewModel(state, null),
    (seat) => phase.totalScores[seat] ?? 0,
  );
  const ranking: RoomReviewPage = {
    key: 'standings',
    label: state.turnHistory.length ? '最终排名' : null,
    blocks: [
      {
        kind: 'drawingStandings',
        counts: total,
        rows: ranked.map((row) => ({
          ...row,
          ...person(row.seat),
          received: byArtist.get(row.seat) ?? EMPTY_DRAWING_REACTION_COUNTS,
          ...(isBotSeat(state.roster, row.seat) ? { tag: DRAWGUESS_BOT_TAG } : {}),
        })),
      },
    ],
  };
  const turns = state.turnHistory.map((turn): RoomReviewPage => {
    const { entryId, pngEntry } = turn;
    const label = `第 ${turn.turnIndex + 1} 轮`;
    const artist = person(turn.drawerSeat);
    const caption = `${label} · ${artist.displayName} 作画`;
    let drawing: ReviewBlock;
    if (entryId === null) {
      drawing = { kind: 'paragraph', caption, text: '未提交画作', isMissing: true };
    } else {
      if (pngEntry === null)
        throw new Error(
          `[FAIL-FAST] DrawGuess turn ${turn.turnIndex} drawing ${entryId} has no media`,
        );
      drawing = {
        kind: 'image',
        assetId: entryId,
        ...(pngEntry.replay ? { replay: { game: 'drawguess' as const, roomCode } } : {}),
        credit: { label, artist },
        caption,
        aspectRatio: pngEntry.width / pngEntry.height,
        load: (signal) => loadDrawing(entryId, signal),
      };
    }
    return {
      key: `turn-${turn.turnIndex}`,
      label,
      blocks: [
        drawing,
        {
          kind: 'drawingResult',
          result: drawGuessResult(turn, person),
          counts: countDrawGuessRoundReactionReceipts(turn.reactionsBySeat),
        },
      ],
    };
  });
  return {
    presentation: 'journal',
    roundKey: `game-${state.gameSequence}`,
    kicker: `第 ${state.gameSequence} 局 · 终局`,
    fileStem: `drawguess-${roomCode}-${state.gameSequence}`,
    pages: [ranking, ...turns],
  };
}
