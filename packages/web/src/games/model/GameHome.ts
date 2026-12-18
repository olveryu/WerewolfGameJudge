/** Home-surface contracts each client game module contributes. */
import type { ComponentType, SVGProps } from 'react';

import type { GameBoxArt } from '@/features/navigation/model/gameBoxArt';

/**
 * Home placement tier of a game mode.
 * - 'main': games grouped under 主游戏 in the picker.
 * - 'mini': lightweight party games, grouped under 小游戏.
 */
export type GameHomeTier = 'main' | 'mini';

export interface GameModePresentation {
  readonly displayName: string;
  /** Ionicons glyph from `~icons/ion/*`. */
  readonly Icon: ComponentType<SVGProps<SVGSVGElement>>;
  readonly tier: GameHomeTier;
  /** Creation entry lives directly on Home rather than in the game picker. */
  readonly createPlacement?: 'home';
  /** Theme color behind the game's icon where the game has no key art. */
  readonly coverFill: string;
  /** Key art URL; games without art show their icon on `coverFill` (Home, the guide's cover). */
  readonly artUrl?: string;
  /**
   * The game's board-game box on the game picker's shelves: `gameBoxArt('<gameType>')`, which
   * fails fast when the box was not exported (scripts/game-box/README.md).
   */
  readonly boxArt: GameBoxArt;
}

export interface GameAnnouncementTabContribution {
  /** Stable within one game module. */
  readonly id: string;
  readonly label: string;
  /** Tab body code is available at start-up; mounting remains controlled by the modal. */
  readonly Content: ComponentType;
}

export interface GameHomeContribution {
  readonly mode: GameModePresentation;
  /** Game-owned tabs of the Home announcement modal, after the shared changelog tab. */
  readonly announcementTabs?: readonly GameAnnouncementTabContribution[];
}
