/**
 * 画画接龙进行中阶段的信息条（docs/room-stage-layout-design.md）：第几棒、提交名单与倒计时。
 * 纯投影，提交分组取自共享座位数据源（座位状态徽标）。
 */

import {
  getPictionaryRelayStepCount,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import {
  countRoomStageRoster,
  groupRoomStageRoster,
  relayStepChip,
  type RoomStageHudModel,
  type RoomStageRosterModel,
  type RoomStageTimerModel,
} from '@/features/room/model/RoomStage';

export interface PictionaryStageHudInput {
  readonly state: PictionaryState;
  /** Remaining seconds of the phase deadline; null when the phase has none. */
  readonly remainingSeconds: number | null;
  readonly seats: RoomSeatDataSource;
}

const PENDING_LABEL = '作答中';

/** Every seat answers at once, so the roster has no acting seat; the host controls bot seats. */
function createSubmissionRoster(seats: RoomSeatDataSource): RoomStageRosterModel {
  const { done, total } = countRoomStageRoster(
    groupRoomStageRoster(seats, { actingSeat: null, pendingLabel: PENDING_LABEL }),
  );
  return {
    chipLabel: `已交 ${done}/${total}`,
    title: '提交情况',
    sections: {
      kind: 'progress',
      groupTitles: { acting: PENDING_LABEL, pending: '还没交', done: '已交' },
      actingSeat: null,
    },
    pendingLabel: PENDING_LABEL,
  };
}

/** A zero-second handoff has nothing to count down. */
function createTransitionTimer(input: PictionaryStageHudInput): RoomStageTimerModel | null {
  const totalSeconds = input.state.config.transitionDurationSeconds;
  if (input.remainingSeconds === null) {
    throw new Error('Pictionary transition has no remaining seconds');
  }
  if (totalSeconds === 0) return null;
  return { label: '换棒', remainingSeconds: input.remainingSeconds, totalSeconds };
}

/**
 * Builds the information bar for answering and transition; null for the lobby, the
 * gallery and a finished round, which are not stage content.
 */
export function createPictionaryStageHud(input: PictionaryStageHudInput): RoomStageHudModel | null {
  const { state } = input;
  if (state.phase !== 'answering' && state.phase !== 'transition') {
    return null;
  }
  const stepChips = [
    relayStepChip(state.stepIndex, getPictionaryRelayStepCount(state.config.numberOfPlayers)),
  ];
  switch (state.phase) {
    case 'answering': {
      const complete = state.readySeats.length === state.config.numberOfPlayers;
      const totalSeconds = state.config.stageLimitSeconds;
      return {
        chips: stepChips,
        roster: {
          ...createSubmissionRoster(input.seats),
          settlementSeconds: complete ? input.remainingSeconds : null,
        },
        timer:
          complete || totalSeconds === null
            ? null
            : { label: '本棒', remainingSeconds: input.remainingSeconds, totalSeconds },
        secondaryChips: [],
      };
    }
    case 'transition':
      return {
        chips: stepChips,
        roster: null,
        timer: createTransitionTimer(input),
        secondaryChips: [],
      };
  }
}
