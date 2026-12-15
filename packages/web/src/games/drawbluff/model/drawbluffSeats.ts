/** Seat facts the Drawbluff stage reads by seat number. */

import type { DrawbluffViewModel } from '@game-judge/game-engine/games/drawbluff/public';

/** The seated player's display name; every seat a match names is occupied, so a gap is a bug. */
export function requireSeatPlayer(viewModel: DrawbluffViewModel, seat: number): string {
  const view = viewModel.seats.find((item) => item.seat === seat);
  if (view === undefined)
    throw new Error(`[FAIL-FAST] drawbluff(seats): seat ${seat} has no player`);
  return view.displayName;
}
