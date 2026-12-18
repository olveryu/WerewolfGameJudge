/**
 * The Drawbluff information bar for stage content (docs/room-stage-layout-design.md): where the
 * match is and who has handed in. Pure projection; the roster groups come from the shared seat
 * data source (the seat badges).
 */

import type { DrawbluffMatchView } from '@game-judge/game-engine/games/drawbluff/public';

import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import {
  groupRoomStageRoster,
  type RoomStageHudModel,
  type RoomStageRosterGroups,
  type RoomStageRosterModel,
} from '@/features/room/model/RoomStage';

import {
  DRAWBLUFF_SUBMISSION_LABELS,
  isDrawbluffGuessingStage,
  isDrawbluffSubmissionStage,
  requireDrawbluffArtistSeat,
} from './drawbluffSubmission';

export interface DrawbluffStageHudInput {
  /** Non-null: the caller builds the bar only for stage content. */
  readonly match: DrawbluffMatchView;
  readonly seats: RoomSeatDataSource;
}

const ROSTER_TITLE = '本轮玩家';
const ARTIST_GROUP_TITLE = '画手';
/** Stages without hand-ins (dealing words, reveal) keep the room's waiting wording. */
const IDLE_LABEL = '等待';

/** Progress only, no phase word: the task heading names the phase. */
function progressLabel(match: DrawbluffMatchView): string {
  const picture = `画 ${match.pictureIndex + 1}/${match.pictureCount}`;
  const guessing = isDrawbluffGuessingStage(match.stage);
  if (match.rounds === 1) return guessing ? picture : `第 ${match.round} 轮`;
  return guessing ? `第 ${match.round} 轮 · ${picture}` : `第 ${match.round}/${match.rounds} 轮`;
}

/** The artist hands nothing in while the others guess, so the count leaves the acting group out. */
function submissionCount(groups: RoomStageRosterGroups) {
  return { done: groups.done.length, total: groups.pending.length + groups.done.length };
}

function createRoster(input: DrawbluffStageHudInput): RoomStageRosterModel {
  const { match, seats } = input;
  const actingSeat = isDrawbluffGuessingStage(match.stage)
    ? requireDrawbluffArtistSeat(match)
    : null;
  const { stage } = match;
  if (!isDrawbluffSubmissionStage(stage)) {
    const groups = groupRoomStageRoster(seats, { actingSeat, pendingLabel: IDLE_LABEL });
    const total = groups.acting.length + groups.pending.length + groups.done.length;
    return {
      chipLabel: `名单 ${total} 人`,
      title: ROSTER_TITLE,
      sections: {
        kind: 'progress',
        groupTitles: { acting: ARTIST_GROUP_TITLE, pending: IDLE_LABEL, done: IDLE_LABEL },
        actingSeat,
      },
      pendingLabel: IDLE_LABEL,
      isUrgent: false,
    };
  }
  const labels = DRAWBLUFF_SUBMISSION_LABELS[stage];
  const { done, total } = submissionCount(
    groupRoomStageRoster(seats, { actingSeat, pendingLabel: labels.pending }),
  );
  return {
    chipLabel: `${labels.done} ${done}/${total}`,
    title: ROSTER_TITLE,
    sections: {
      kind: 'progress',
      groupTitles: {
        acting: ARTIST_GROUP_TITLE,
        pending: labels.pendingGroup,
        done: labels.doneGroup,
      },
      actingSeat,
    },
    pendingLabel: labels.pending,
    isUrgent: false,
  };
}

export function createDrawbluffStageHud(input: DrawbluffStageHudInput): RoomStageHudModel {
  return {
    chips: [{ key: 'progress', label: progressLabel(input.match), detail: null, tone: 'neutral' }],
    roster: createRoster(input),
    // Progress only: every settle countdown (drawing, writing, voting) is the shared sentence
    // beside the key it settles, in the task footer.
    timer: null,
    secondaryChips: [],
  };
}
