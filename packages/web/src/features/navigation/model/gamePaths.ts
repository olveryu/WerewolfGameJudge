/**
 * URL builders for game-owned routes and the game picker; the route table in app/routes.tsx
 * declares the same shapes. Catalog-free, so a game's own pages (its configuration) build these
 * paths without importing every game.
 */
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import type { GameHomeTier, GameModePresentation } from '@/games/model/GameHome';

/** Creating a room lists the games Home does not create directly; the guide lists every game. */
export type GamePickerPurpose = 'create' | 'guide';

export function gameConfigCreatePath(gameType: GameType): string {
  return `/game/${gameType}/config/create`;
}

export function gameGuidePath(gameType: GameType, roomCode: string | null): string {
  return roomCode === null ? `/game/${gameType}/guide` : `/game/${gameType}/guide/${roomCode}`;
}

/** The picker's entry page: one box per tier. */
export function gamePickerPath(purpose: GamePickerPurpose): string {
  return `/games?purpose=${purpose}`;
}

/** One tier's shelf of the picker. */
export function gamePickerTierPath(purpose: GamePickerPurpose, tier: GameHomeTier): string {
  return `/games/${tier}?purpose=${purpose}`;
}

/**
 * Where a new room's configuration goes back to when it was opened without history: the place
 * its creation entry lives (Home for a game Home creates directly, else its tier's shelf).
 */
export function gameConfigCreateParentPath(
  mode: Pick<GameModePresentation, 'tier' | 'createPlacement'>,
): string {
  return mode.createPlacement === 'home' ? '/' : gamePickerTierPath('create', mode.tier);
}
