/**
 * The Drawbluff information bar for stage content (docs/room-stage-layout-design.md): where the
 * match is, who has handed in and when submissions close. Pure projection;
 * the roster groups come from the shared seat data source (the seat badges).
 */

import type { DrawbluffMatchView } from '@game-judge/game-engine/games/drawbluff/public';

import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import {
  artistChip,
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
  readonly stageLimitSeconds: number | null;
  readonly remainingSeconds: number | null;
  readonly seats: RoomSeatDataSource;
}

const ROSTER_TITLE = '本轮玩家';
const ARTIST_GROUP_TITLE = '画手';
/** Stages without hand-ins (dealing words, reveal) keep the room's waiting wording. */
const IDLE_LABEL = '等待';
const HAND_IN_ART = {
  wordSelect: 'cards',
  drawing: 'paint',
  writing: 'quill',
  voting: 'ballot',
} as const;

/** Progress only, no phase word: the task heading names the phase. */
function progressLabel(match: DrawbluffMatchView): string {
  const picture = `第 ${match.pictureIndex + 1}/${match.pictureCount} 幅`;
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
  if (stage === 'voting') {
    const labels = DRAWBLUFF_SUBMISSION_LABELS.voting;
    return {
      chipLabel: `${labels.done} ${match.voteCount}/${match.voterCount}`,
      illustrated: true,
      progressArt: HAND_IN_ART.voting,
      settlementSeconds: match.voteCount === match.voterCount ? input.remainingSeconds : null,
      settlementVerb: '揭晓',
      title: ROSTER_TITLE,
      sections: {
        kind: 'progress',
        groupTitles: { acting: ARTIST_GROUP_TITLE, pending: IDLE_LABEL, done: IDLE_LABEL },
        actingSeat,
      },
      pendingLabel: IDLE_LABEL,
    };
  }
  if (!isDrawbluffSubmissionStage(stage)) {
    const groups = groupRoomStageRoster(seats, { actingSeat, pendingLabel: IDLE_LABEL });
    const total = groups.acting.length + groups.pending.length + groups.done.length;
    return {
      chipLabel: `名单 ${total} 人`,
      illustrated: true,
      title: ROSTER_TITLE,
      sections: {
        kind: 'progress',
        groupTitles: { acting: ARTIST_GROUP_TITLE, pending: IDLE_LABEL, done: IDLE_LABEL },
        actingSeat,
      },
      pendingLabel: IDLE_LABEL,
    };
  }
  const labels = match.collecting
    ? { done: '已收稿', pending: '待收稿', pendingGroup: '待收稿', doneGroup: '已收稿' }
    : DRAWBLUFF_SUBMISSION_LABELS[stage];
  const { done, total } = submissionCount(
    groupRoomStageRoster(seats, { actingSeat, pendingLabel: labels.pending }),
  );
  return {
    chipLabel: `${match.collecting ? '已收' : labels.done} ${done}/${total}`,
    illustrated: true,
    progressArt: HAND_IN_ART[stage],
    settlementSeconds: done === total ? input.remainingSeconds : null,
    settlementVerb: '结算',
    title: ROSTER_TITLE,
    sections: {
      kind: 'progress',
      ledger: { pending: labels.pending, done: labels.done },
      groupTitles: {
        acting: ARTIST_GROUP_TITLE,
        pending: labels.pendingGroup,
        done: labels.doneGroup,
      },
      actingSeat,
    },
    pendingLabel: labels.pending,
  };
}

export function createDrawbluffStageHud(input: DrawbluffStageHudInput): RoomStageHudModel {
  const roster = createRoster(input);
  const { stage } = input.match;
  const timing =
    input.stageLimitSeconds !== null &&
    input.remainingSeconds !== null &&
    roster.settlementSeconds === null &&
    isDrawbluffSubmissionStage(stage);
  return {
    chips: [
      { key: 'progress', label: progressLabel(input.match), detail: null, tone: 'neutral' },
      ...(input.match.stage === 'reveal'
        ? [artistChip(input.seats, requireDrawbluffArtistSeat(input.match))]
        : []),
    ],
    roster,
    ...(!isDrawbluffSubmissionStage(input.match.stage) && { rosterPlacement: 'primary' }),
    timer: timing
      ? {
          label: DRAWBLUFF_SUBMISSION_LABELS[stage].pending,
          remainingSeconds: input.remainingSeconds,
          totalSeconds: input.stageLimitSeconds,
        }
      : null,
    secondaryChips: [],
  };
}
