/** Shared profile-card model with explicit game-owned presentation extensions. */

import type { RoomProfileCommandKind } from '../controllers/useRoomProfileController';
import type { RoomProfileTarget } from './RoomCapabilities';

export interface RoomProfileCardModel {
  readonly target: RoomProfileTarget;
  readonly isSelf: boolean;
  readonly onClose: () => void;
  readonly onKick: (() => void) | null;
  readonly onLeaveSeat: (() => void) | null;
  /**
   * The seat action pressed on this card and still in flight: its key is busy, and the card holds
   * (no close key, backdrop or Escape) until the command settles.
   */
  readonly pendingCommand: RoomProfileCommandKind | null;
  /**
   * Game-specific public stats section, as data: the card renders the
   * section title and asks the game's Screen (via RoomShell's
   * profileDetailsRenderer) to render the stats for statsUserId.
   */
  readonly gameDetails: {
    readonly title: string;
    readonly statsUserId: string;
    readonly countLabel: string;
  } | null;
}
