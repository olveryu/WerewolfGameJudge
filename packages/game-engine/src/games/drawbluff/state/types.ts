/** Authoritative 画里有话 state. */

import type { GameConfigSchema } from '../../../platform/config/configSchema';
import {
  ADULT_WORDS_FIELD,
  DEFAULT_INCLUDES_ADULT_WORDS,
  isValidConfig,
  stageLimitField,
} from '../../../platform/config/configSchema';
import type { BaseGameState } from '../../../platform/protocol/roomSnapshot';
import type { RoomSeatProfile } from '../../../platform/room/roster';
import {
  countOccupiedSeats,
  findRosterSeatByUserId,
  type RosterMap,
  type SeatOccupant,
} from '../../../platform/room/seating';
import type { DrawbluffMatch } from '../domain/match';

export const DRAWBLUFF_GAME_TYPE = 'drawbluff' as const;

export const DRAWBLUFF_MIN_PLAYERS = 4;
export const DRAWBLUFF_MAX_PLAYERS = 15;
export const DRAWBLUFF_DEFAULT_PLAYERS = 6;
export const DRAWBLUFF_ROUNDS = { min: 1, max: 3 } as const;

export interface DrawbluffConfig {
  readonly numberOfPlayers: number;
  readonly rounds: number;
  readonly drawingLimitSeconds: number | null;
  readonly writingLimitSeconds: number | null;
  readonly votingLimitSeconds: number | null;
  readonly includesAdultWords: boolean;
}

export const DEFAULT_DRAWBLUFF_CONFIG: DrawbluffConfig = {
  numberOfPlayers: DRAWBLUFF_DEFAULT_PLAYERS,
  rounds: 1,
  drawingLimitSeconds: null,
  writingLimitSeconds: null,
  votingLimitSeconds: null,
  includesAdultWords: DEFAULT_INCLUDES_ADULT_WORDS,
};

export const DRAWBLUFF_CONFIG_SCHEMA: GameConfigSchema<DrawbluffConfig> = {
  fields: {
    numberOfPlayers: {
      kind: 'count',
      label: '玩家人数',
      hint: '开局要求坐满全部座位。',
      min: DRAWBLUFF_MIN_PLAYERS,
      max: DRAWBLUFF_MAX_PLAYERS,
    },
    rounds: {
      kind: 'count',
      label: '每人作画轮数',
      ...DRAWBLUFF_ROUNDS,
      unit: '轮',
    },
    drawingLimitSeconds: { ...stageLimitField('作画限时'), hint: '每轮选题完成后开始计时' },
    writingLimitSeconds: { ...stageLimitField('编答案限时'), hint: '每幅画开始编答案时重新计时' },
    votingLimitSeconds: {
      ...stageLimitField('投票限时'),
      hint: '每幅画开始投票时重新计时，到时未投视为弃权',
    },
    includesAdultWords: ADULT_WORDS_FIELD,
  },
  defaults: DEFAULT_DRAWBLUFF_CONFIG,
  validate: () => null,
};

/** Resolves the creation or voting limit, independently of the all-ready countdown. */
export function drawbluffStageLimit(config: DrawbluffConfig, stage: DrawbluffMatch['stage']) {
  switch (stage) {
    case 'wordSelect':
      return 15;
    case 'drawing':
      return config.drawingLimitSeconds;
    case 'writing':
      return config.writingLimitSeconds;
    case 'voting':
      return config.votingLimitSeconds;
    default:
      return null;
  }
}

/** Checks supported lobby settings without replacing invalid values. */
export function isValidDrawbluffConfig(config: DrawbluffConfig): boolean {
  return isValidConfig(DRAWBLUFF_CONFIG_SCHEMA, config);
}

export type DrawbluffPhase =
  { readonly kind: 'lobby' } | { readonly kind: 'playing' } | { readonly kind: 'ended' };

export const DRAWBLUFF_PHASES = ['lobby', 'playing', 'ended'] as const;
export type DrawbluffPhaseKind = (typeof DRAWBLUFF_PHASES)[number];

export interface DrawbluffHumanSeat extends SeatOccupant {
  readonly profile: RoomSeatProfile;
}

export interface DrawbluffRoomBase extends BaseGameState<typeof DRAWBLUFF_GAME_TYPE> {
  readonly phase: DrawbluffPhase;
  readonly phaseRevision: number;
  readonly config: DrawbluffConfig;
  readonly roster: RosterMap<DrawbluffHumanSeat>;
  /** 已完成的对局序号（从 0 开始）；每次开局递增，用于结算幂等。 */
  readonly gameSequence: number;
  /** 终局结算 effect 恰好发出一次的标记。 */
  readonly xpSettled: boolean;
}

export interface DrawbluffState extends DrawbluffRoomBase {
  readonly match: DrawbluffMatch | null;
}

/** Returns the seat held by a user, or null when they hold no seat. */
export function getDrawbluffUserSeat(state: DrawbluffRoomBase, userId: string): number | null {
  return findRosterSeatByUserId(state.roster, state.config.numberOfPlayers, userId);
}

/** Counts occupied seats (real humans plus bots). */
export function getDrawbluffOccupiedSeatCount(state: DrawbluffRoomBase): number {
  return countOccupiedSeats(state.roster);
}

/** Seat is playable: occupied by a real human or a bot. */
export function isDrawbluffOccupiedSeat(state: DrawbluffRoomBase, seat: number): boolean {
  return state.roster[seat] != null;
}
