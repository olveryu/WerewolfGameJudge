import type { RoomCapability } from './RoomCapabilities';
import type { RoomSeatDataSource } from './RoomSeatDataSource';
import type { RoomControlledSeatModel } from './RoomShellModel';
import { type RoomStageRosterModel, sectionRoomStageRoster } from './RoomStage';

interface BotGroup {
  readonly title: string | null;
  readonly seats: readonly number[];
}

export interface RoomBotMenu {
  readonly current: RoomControlledSeatModel | null;
  readonly urgent: boolean;
  readonly groups: readonly BotGroup[];
  readonly select: (seat: number) => void;
}

/** Seat boards offer all bots. A stage offers only its roster's unfinished bots. */
export function buildRoomBotMenu(
  source: RoomSeatDataSource,
  surface: 'seats' | RoomStageRosterModel | null,
  capability: RoomCapability<readonly [seat: number]>,
  current: RoomControlledSeatModel | null,
): RoomBotMenu | null {
  if (!capability.isAllowed) return null;
  const groups: BotGroup[] = [];
  if (surface === 'seats') {
    const seats: number[] = [];
    for (let index = 0; index < source.count; index++) {
      const { seat, player } = source.getSeat(index);
      if (player?.occupant.kind === 'bot' && seat !== current?.seat) {
        seats.push(seat);
      }
    }
    if (seats.length) groups.push({ title: null, seats });
  } else if (surface !== null) {
    for (const section of sectionRoomStageRoster(source, surface)) {
      const seats = section.entries
        .filter((entry) => entry.isBot && entry.seat !== current?.seat && entry.group !== 'done')
        .map((entry) => entry.seat);
      if (seats.length) groups.push({ title: section.title, seats });
    }
  }
  if (current === null && !groups.length) return null;
  return {
    current,
    groups,
    urgent: current === null && surface !== 'seats' && surface?.isUrgent === true,
    select: capability.execute,
  };
}
