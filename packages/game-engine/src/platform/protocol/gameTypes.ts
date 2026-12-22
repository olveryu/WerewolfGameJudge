/** Canonical game identifiers shared by every runtime. */

export const GAME_TYPES = [
  'werewolf',
  'avalon',
  'drawguess',
  'fibking',
  'pictionary',
  'undercover',
  'storyrelay',
  'spotmatch',
  'secrethitler',
  'decrypto',
  'toolbox',
  'drawbluff',
  'forehead',
] as const;

export type GameType = (typeof GAME_TYPES)[number];

export const WEREWOLF_GAME_TYPE = 'werewolf' as const satisfies GameType;
export const FIBKING_GAME_TYPE = 'fibking' as const satisfies GameType;
export const PICTIONARY_GAME_TYPE = 'pictionary' as const satisfies GameType;
export const DRAWGUESS_GAME_TYPE_ID = 'drawguess' as const satisfies GameType;
export const UNDERCOVER_GAME_TYPE = 'undercover' as const satisfies GameType;

export type WerewolfGameType = typeof WEREWOLF_GAME_TYPE;
export type FibKingGameType = typeof FIBKING_GAME_TYPE;
export type PictionaryGameType = typeof PICTIONARY_GAME_TYPE;
export type DrawGuessGameType = typeof DRAWGUESS_GAME_TYPE_ID;
export type UndercoverGameType = typeof UNDERCOVER_GAME_TYPE;

export function isGameType(value: unknown): value is GameType {
  return GAME_TYPES.some((gameType) => gameType === value);
}

export function parseGameType(value: unknown): GameType {
  if (!isGameType(value)) {
    throw new Error(`Unknown game type: ${String(value)}`);
  }
  return value;
}
