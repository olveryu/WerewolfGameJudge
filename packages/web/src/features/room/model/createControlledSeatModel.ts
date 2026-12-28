import type { RoomSeatDataSource } from './RoomSeatDataSource';
import type { RoomControlledSeatModel } from './RoomShellModel';

export interface ControlledSeatModelInput {
  readonly controlledSeat: number | null;
  readonly seatSource: RoomSeatDataSource;
  readonly release: () => void;
  /** Game name for error messages, e.g. 'Werewolf', 'Avalon'. */
  readonly gameName: string;
}

/** Keep release available for the active bot, even without a roster. */
export function createControlledSeatModel(
  input: ControlledSeatModelInput,
): RoomControlledSeatModel | null {
  if (input.controlledSeat === null) return null;
  const occupant = input.seatSource.getSeat(input.controlledSeat).player?.occupant;
  if (occupant?.kind !== 'bot' || occupant.seat !== input.controlledSeat) {
    throw new Error(
      `Controlled ${input.gameName} seat ${input.controlledSeat} has no matching bot`,
    );
  }
  return {
    seat: input.controlledSeat,
    onRelease: input.release,
  };
}
