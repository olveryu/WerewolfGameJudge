/** Shared game facts, independent of package layout and deployment wiring. */
import type { GameType } from '../platform/protocol/gameTypes';
import { GAME_COMPLETION_REWARDS } from '../product/rewards/earnings';

export type GameRegistrationRewards =
  | {
      readonly policy: 'flat';
      readonly xpEarned: number;
      readonly dailyCompletionTarget: number;
    }
  | { readonly policy: 'levelRoll' }
  | { readonly policy: 'none' };

export interface GameRegistration<TGameType extends GameType = GameType> {
  readonly gameType: TGameType;
  /** Only production games appear on player-facing surfaces. */
  readonly isProduction: boolean;
  readonly hasAssistant: boolean;
  readonly rewards: GameRegistrationRewards;
}

export const GAME_REGISTRY = {
  werewolf: {
    gameType: 'werewolf',
    isProduction: true,
    hasAssistant: true,
    rewards: { policy: 'levelRoll' },
  },
  avalon: {
    gameType: 'avalon',
    isProduction: true,
    hasAssistant: true,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.avalon },
  },
  drawguess: {
    gameType: 'drawguess',
    isProduction: true,
    hasAssistant: false,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.drawguess },
  },
  fibking: {
    gameType: 'fibking',
    isProduction: true,
    hasAssistant: false,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.fibking },
  },
  pictionary: {
    gameType: 'pictionary',
    isProduction: true,
    hasAssistant: false,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.pictionary },
  },
  undercover: {
    gameType: 'undercover',
    isProduction: true,
    hasAssistant: false,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.undercover },
  },
  storyrelay: {
    gameType: 'storyrelay',
    isProduction: true,
    hasAssistant: false,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.storyrelay },
  },
  spotmatch: {
    gameType: 'spotmatch',
    isProduction: true,
    hasAssistant: false,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.spotmatch },
  },
  secrethitler: {
    gameType: 'secrethitler',
    isProduction: true,
    hasAssistant: true,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.secrethitler },
  },
  decrypto: {
    gameType: 'decrypto',
    isProduction: true,
    hasAssistant: false,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.decrypto },
  },
  toolbox: {
    gameType: 'toolbox',
    isProduction: true,
    hasAssistant: false,
    rewards: { policy: 'none' },
  },
  drawbluff: {
    gameType: 'drawbluff',
    isProduction: true,
    hasAssistant: false,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.drawbluff },
  },
  forehead: {
    gameType: 'forehead',
    isProduction: false,
    hasAssistant: false,
    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.forehead },
  },
} as const satisfies { readonly [TGameType in GameType]: GameRegistration<TGameType> };

export type GameRegistry = typeof GAME_REGISTRY;
