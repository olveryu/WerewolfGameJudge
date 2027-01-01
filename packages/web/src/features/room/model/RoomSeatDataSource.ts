/** Lazy seat data consumed by the shared room board. */

import type { RoomOccupant } from './RoomOccupant';

export type RoomSeatHighlight = 'none' | 'danger' | 'info' | 'selected' | 'controlled';

export interface RoomSeatStatusBadge {
  readonly label: string;
  readonly tone: 'primary' | 'info' | 'success' | 'warning' | 'muted' | 'danger';
}

/** Public seat identity, independent of selection and action completion. */
export interface RoomSeatMarker {
  readonly key: string;
  readonly label: string;
  /**
   * `lead` marks the seat that leads this turn (Avalon's leader, Hitler's president): the marker
   * reads in the warning ink and the seat is outlined in it. `info` is a plain role tag.
   */
  readonly tone: 'lead' | 'info';
}

/** Opt-in layered presentation; null retains the game's existing seat presentation. */
export interface RoomSeatIndicators {
  readonly markers: readonly RoomSeatMarker[];
  readonly selection: {
    readonly kind: 'available' | 'preselected' | 'selected';
    readonly label: string | null;
    /** Only repeat a selection below the name when the public lineup doesn't identify it. */
    readonly showLabel?: boolean;
  } | null;
  readonly progressLabel: string | null;
}

export interface RoomSeatPlayer {
  readonly occupant: RoomOccupant;
  readonly displayName: string;
  readonly avatarUrl?: string;
  readonly avatarFrame?: string;
  readonly seatFlair?: string;
  readonly seatAnimation?: string;
  readonly nameStyle?: string;
  readonly seatPetId?: string;
  readonly level?: number;
  readonly isAnonymous: boolean;
}

export interface RoomSeatViewModel {
  readonly seat: number;
  readonly player: RoomSeatPlayer | null;
  readonly isSelf: boolean;
  /** Shown only when the game identifies the host on the public seating chart. */
  readonly isHost?: boolean;
  readonly highlight: RoomSeatHighlight;
  readonly secondaryLabel: string | null;
  readonly disabledReason?: string;
  readonly isSelectionUnavailable?: boolean;
  readonly selectionMark?: 'seal';
  readonly showReadyBadge: boolean;
  readonly statusBadge: RoomSeatStatusBadge | null;
  readonly indicators: RoomSeatIndicators | null;
  readonly isStatusEmphasized: boolean;
  readonly showLevel: boolean;
  readonly decorationsEnabled: boolean;
}

/**
 * Index-addressable source. The board asks only for seats in rendered rows, so a game does not
 * need to allocate an array proportional to its configured player count.
 */
export interface RoomSeatDataSource {
  readonly count: number;
  readonly revision: string | number;
  getSeat(index: number): RoomSeatViewModel;
}

/** Resolve the public occupant only after the game has disclosed the seat. */
export function requireSeatPlayer(source: RoomSeatDataSource, seat: number): RoomSeatPlayer {
  const { player } = source.getSeat(seat);
  if (player === null)
    throw new Error(`[FAIL-FAST] Missing public player at disclosed seat ${seat}`);
  return player;
}

export function formatRoomSeat(seat: number): string {
  if (!Number.isSafeInteger(seat) || seat < 0) {
    throw new Error(`Invalid zero-based seat index: ${seat}`);
  }
  return `${seat + 1}号`;
}
