/**
 * Which seats have handed in at each Drawbluff stage, and the words the seat board and roster use
 * for it. One table: the seat badges and the information bar both read it.
 */

import type { DrawbluffMatchView } from '@game-judge/game-engine/games/drawbluff/public';

import type { RoomSeatStatusBadge } from '@/features/room/model/RoomSeatDataSource';
import { submissionStatusBadge } from '@/features/room/model/RoomStage';

/** A stage where every seat (or every guesser) hands something in. */
export type DrawbluffSubmissionStage =
  'wordSelect' | 'drawing' | 'collecting' | 'writing' | 'voting';

interface DrawbluffSubmissionLabels {
  readonly done: string;
  readonly pending: string;
  /** Roster group headings: still working, handed in. */
  readonly pendingGroup: string;
  readonly doneGroup: string;
}

export const DRAWBLUFF_SUBMISSION_LABELS = {
  wordSelect: { done: '已选', pending: '选题中', pendingGroup: '还没选', doneGroup: '已选' },
  // Drawing counts the artists marked done; collecting then counts the drawings uploaded.
  drawing: { done: '已画好', pending: '作画中', pendingGroup: '还没画好', doneGroup: '已画好' },
  collecting: { done: '已交画', pending: '交画中', pendingGroup: '还没交画', doneGroup: '已交画' },
  writing: { done: '已交', pending: '编答案中', pendingGroup: '还没交', doneGroup: '已交' },
  voting: { done: '已投', pending: '投票中', pendingGroup: '还没投', doneGroup: '已投' },
} as const satisfies Record<DrawbluffSubmissionStage, DrawbluffSubmissionLabels>;

export function isDrawbluffSubmissionStage(
  stage: DrawbluffMatchView['stage'],
): stage is DrawbluffSubmissionStage {
  return (
    stage === 'wordSelect' ||
    stage === 'drawing' ||
    stage === 'collecting' ||
    stage === 'writing' ||
    stage === 'voting'
  );
}

/** The guessing stages show one picture; its artist hands nothing in. */
export function isDrawbluffGuessingStage(stage: DrawbluffMatchView['stage']): boolean {
  return stage === 'writing' || stage === 'voting' || stage === 'reveal';
}

function submittedSeats(match: DrawbluffMatchView, stage: DrawbluffSubmissionStage) {
  switch (stage) {
    case 'wordSelect':
      return match.selectedWordSeats;
    case 'drawing':
      return match.readyDrawingSeats;
    case 'collecting':
      return match.submittedDrawingSeats;
    case 'writing':
      return match.submittedAnswerSeats;
    case 'voting':
      return match.submittedVoteSeats;
  }
}

/** The artist of the picture on screen; a guessing stage without one is a projection bug. */
export function requireDrawbluffArtistSeat(match: DrawbluffMatchView): number {
  if (match.currentPicture === null)
    throw new Error(
      `[FAIL-FAST] drawbluff(stage): ${match.stage} picture ${match.pictureIndex} has no current picture`,
    );
  return match.currentPicture.artistSeat;
}

/**
 * The seat's hand-in badge: done or still working at a hand-in stage. The current picture's artist
 * hands nothing in during the guessing stages, so the roster's acting group carries no badge.
 */
export function drawbluffSubmissionBadge(
  match: DrawbluffMatchView,
  seat: number,
): RoomSeatStatusBadge | null {
  const { stage } = match;
  if (!isDrawbluffSubmissionStage(stage)) return null;
  if (isDrawbluffGuessingStage(stage) && requireDrawbluffArtistSeat(match) === seat) return null;
  return submissionStatusBadge(
    DRAWBLUFF_SUBMISSION_LABELS[stage],
    submittedSeats(match, stage).includes(seat),
  );
}
