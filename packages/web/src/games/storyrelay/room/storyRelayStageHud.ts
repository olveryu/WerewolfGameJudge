/**
 * 轮流讲故事进行中阶段的信息条（docs/room-stage-layout-design.md）：第几段、提交名单与倒计时。
 * 纯投影，名单分组取自共享座位数据源（座位状态徽标）。
 */

import type { StoryRelayState } from '@game-judge/game-engine/games/storyrelay/public';

import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import {
  countRoomStageRoster,
  groupRoomStageRoster,
  relayStepChip,
  type RoomStageHudModel,
  type RoomStageRosterModel,
  type RoomStageTimerModel,
} from '@/features/room/model/RoomStage';

export interface StoryRelayStageHudInput {
  readonly state: StoryRelayState;
  /** Remaining seconds of the phase deadline; null when the phase has none. */
  readonly remainingSeconds: number | null;
  readonly seats: RoomSeatDataSource;
}

/** Every seat writes at once, so the roster has no acting seat; the host controls bot seats. */
function createRoster(seats: RoomSeatDataSource): RoomStageRosterModel {
  const { done, total } = countRoomStageRoster(
    groupRoomStageRoster(seats, { actingSeat: null, pendingLabel: '写作中' }),
  );
  return {
    chipLabel: `已交 ${done}/${total}`,
    title: '提交情况',
    sections: {
      kind: 'progress',
      groupTitles: { acting: '写作中', pending: '还在写', done: '已提交' },
      actingSeat: null,
    },
    pendingLabel: '写作中',
  };
}

/** A zero-second handoff has nothing to count down. */
function createTransitionTimer(input: StoryRelayStageHudInput): RoomStageTimerModel | null {
  const totalSeconds = input.state.config.transitionDurationSeconds;
  if (input.remainingSeconds === null) {
    throw new Error('Story Relay transition has no remaining seconds');
  }
  if (totalSeconds === 0) return null;
  return { label: '换棒', remainingSeconds: input.remainingSeconds, totalSeconds };
}

/**
 * Builds the information bar for answering and transition; null for the lobby, the
 * gallery and a finished round, which are not stage content.
 */
export function createStoryRelayStageHud(input: StoryRelayStageHudInput): RoomStageHudModel | null {
  const { state } = input;
  if (state.phase !== 'answering' && state.phase !== 'transition') {
    return null;
  }
  const stepChips = [relayStepChip(state.stepIndex, state.config.numberOfPlayers)];
  switch (state.phase) {
    case 'answering': {
      const complete = state.readySeats.length === state.config.numberOfPlayers;
      const totalSeconds = state.config.stageLimitSeconds;
      return {
        chips: stepChips,
        roster: {
          ...createRoster(input.seats),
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
