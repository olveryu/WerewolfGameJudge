/** Shared profile-card model with explicit game-owned presentation extensions. */

import type { KeyPress } from '@/components/keyPress';

import type { RoomProfileTarget } from './RoomCapabilities';

export interface RoomProfileCardModel {
  readonly target: RoomProfileTarget;
  readonly isSelf: boolean;
  readonly onClose: () => void;
  /** 移出座位, a room command key; null when not offered. */
  readonly kickKey: KeyPress | null;
  /** 离座, a room command key; null when not offered. */
  readonly leaveKey: KeyPress | null;
  /**
   * A seat action pressed on this card is still in flight: its key is busy, and the card holds
   * (no close key, backdrop or Escape) until the command settles.
   */
  readonly isHeld: boolean;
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
