import type { RoomSeatDataSource } from './RoomSeatDataSource';
import {
  countRoomStageRoster,
  groupRoomStageRoster,
  relayStepChip,
  type RoomStageHudModel,
} from './RoomStage';

interface RelayStageInput {
  readonly state: {
    readonly phase: string;
    readonly collecting: boolean;
    readonly stepIndex: number;
    readonly readySeats: readonly number[];
    readonly config: {
      readonly numberOfPlayers: number;
      readonly stageLimitSeconds: number | null;
      readonly transitionDurationSeconds: number;
    };
  };
  readonly remainingSeconds: number | null;
  readonly seats: RoomSeatDataSource;
}

/** Simultaneous relay tasks share a submission roster, followed by a timed handoff. */
export function createRelayStageHud(
  { state, remainingSeconds, seats }: RelayStageInput,
  stepCount: number,
  groupTitles: { acting: string; pending: string; done: string },
): RoomStageHudModel | null {
  if (state.phase !== 'answering' && state.phase !== 'transition') return null;
  const chips = [relayStepChip(state.stepIndex, stepCount)];
  if (state.phase === 'transition') {
    const totalSeconds = state.config.transitionDurationSeconds;
    if (remainingSeconds === null) throw new Error('Relay transition has no remaining seconds');
    return {
      chips,
      secondaryChips: [],
      roster: null,
      timer: totalSeconds === 0 ? null : { label: '换棒', remainingSeconds, totalSeconds },
    };
  }
  const titles = state.collecting
    ? { acting: '待收稿', pending: '待收稿', done: '已收稿' }
    : groupTitles;
  const pendingLabel = titles.acting;
  const { done, total } = countRoomStageRoster(
    groupRoomStageRoster(seats, { actingSeat: null, pendingLabel }),
  );
  const complete = state.readySeats.length === state.config.numberOfPlayers;
  const totalSeconds = state.config.stageLimitSeconds;
  return {
    chips,
    secondaryChips: [],
    roster: {
      chipLabel: `${state.collecting ? '已收' : '已准备'} ${done}/${total}`,
      title: state.collecting ? '收稿情况' : '准备情况',
      sections: { kind: 'progress', groupTitles: titles, actingSeat: null },
      pendingLabel,
      settlementSeconds: complete ? remainingSeconds : null,
    },
    timer:
      state.collecting || complete || totalSeconds === null
        ? null
        : { label: '本棒', remainingSeconds, totalSeconds },
  };
}
