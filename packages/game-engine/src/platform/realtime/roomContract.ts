import type { GameType } from '../protocol/gameTypes';

// Allocate fresh IDs for incompatible changes. Global 2 was used before #739 was reverted.
export const DEFAULT_ROOM_CONTRACT = 1;
export const GAME_CONTRACT_OVERRIDES: Readonly<Partial<Record<GameType, number>>> = {
  forehead: 3,
};
