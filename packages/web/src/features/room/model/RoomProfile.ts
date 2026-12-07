/** Shared profile-card model with explicit game-owned presentation extensions. */

import type { SubmitKey } from '@/components/keyPress';

import type { RoomProfileTarget } from './RoomCapabilities';

export interface RoomProfileCardModel {
  readonly target: RoomProfileTarget;
  readonly isSelf: boolean;
  readonly onClose: () => void;
  /** Stable room action key for the target, independent of a command's updated snapshot. */
  readonly seatActionKey: string | null;
  /**
   * 移出座位, a room submit key; null when not offered. While a seat key of this card is busy the
   * card holds (close key held, no backdrop or Escape) until its command settles, read from the
   * room's group where the card is drawn.
   */
  readonly kickKey: SubmitKey | null;
  /** 离座, a room submit key; null when not offered. */
  readonly leaveKey: SubmitKey | null;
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
