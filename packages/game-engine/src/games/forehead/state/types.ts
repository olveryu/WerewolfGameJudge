/** Authoritative 猜猜我是谁 state: one deal per game, a frozen seat table and a rotating turn. */

import type { GameConfigSchema } from '../../../platform/config/configSchema';
import { isValidConfig } from '../../../platform/config/configSchema';
import type { BaseGameState } from '../../../platform/protocol/roomSnapshot';
import type { RoomHumanSeat, RoomSeatProfile } from '../../../platform/room/roster';
import {
  countOccupiedSeats,
  findRosterSeatByUserId,
  type RosterMap,
} from '../../../platform/room/seating';
import type { ForeheadTheme } from '../domain/cards';

export const FOREHEAD_GAME_TYPE = 'forehead' as const;

export const FOREHEAD_MIN_PLAYERS = 2;
export const FOREHEAD_MAX_PLAYERS = 8;
const FOREHEAD_DEFAULT_PLAYERS = 4;
/** Cards every seat shares with every other seat; a seat's own card is never one of them. */
export const FOREHEAD_DISTRACTOR_COUNT = 23;
/** Cards in front of one seat: the distractors and the seat's own card. */
export const FOREHEAD_CANDIDATE_COUNT = FOREHEAD_DISTRACTOR_COUNT + 1;

export interface ForeheadConfig {
  readonly numberOfPlayers: number;
  /** The packs in play, at least one, in `FOREHEAD_THEMES` order; a game deals from all of them. */
  readonly themes: readonly ForeheadTheme[];
}

export const DEFAULT_FOREHEAD_CONFIG: ForeheadConfig = {
  numberOfPlayers: FOREHEAD_DEFAULT_PLAYERS,
  themes: ['animals'],
};

export const FOREHEAD_CONFIG_SCHEMA: GameConfigSchema<ForeheadConfig> = {
  fields: {
    numberOfPlayers: {
      kind: 'count',
      label: '玩家人数',
      hint: '开局要求坐满全部座位。',
      min: FOREHEAD_MIN_PLAYERS,
      max: FOREHEAD_MAX_PLAYERS,
    },
    themes: {
      kind: 'choiceSet',
      label: '词库',
      hint: '可以选一个或几个，选几个就把牌混在一起发。',
      options: [
        { value: 'animals', label: '动物', hint: '36 张' },
        { value: 'objects', label: '日常物件', hint: '36 张' },
        { value: 'jobs', label: '职业', hint: '36 张' },
      ],
    },
  },
  defaults: DEFAULT_FOREHEAD_CONFIG,
  validate: () => null,
};

/** Checks supported lobby settings without replacing invalid values. */
export function isValidForeheadConfig(config: ForeheadConfig): boolean {
  return isValidConfig(FOREHEAD_CONFIG_SCHEMA, config);
}

/** What one seat did in a game; the status and the penalty are derived from it. */
export interface ForeheadProgress {
  /** Questions the seat said it asked, at most one a turn: each costs 1 🍅. */
  readonly askCount: number;
  /** The lap in which the seat guessed its card, or null. */
  readonly solvedLap: number | null;
  /** The host removed the seat during the game; a solved seat keeps its result. */
  readonly isRemoved: boolean;
}

/** One frozen participant. Leaving the roster never deletes the row. */
export interface ForeheadPlayer extends ForeheadProgress {
  readonly seat: number;
  /** Null for a test seat (bot). */
  readonly userId: string | null;
  /** The participant's public profile, kept for the board after the seat is cleared. */
  readonly profile: RoomSeatProfile | null;
  readonly answerId: string;
  /** The seat's own card among the shared distractors, in the order the seat sees them. */
  readonly candidateIds: readonly string[];
  /** Rejected guesses in guess order; they never unlock. */
  readonly wrongIds: readonly string[];
  /**
   * Cards the seat crossed out for itself, in the order its client listed them; the order only
   * tells a repeated list from a changed one. A note that changes no rule: the seat may still guess
   * one. A rejected guess leaves this list for `wrongIds`.
   */
  readonly excludedIds: readonly string[];
}

/** A turn settles its question first (asked or not), then its guess (a card or none). */
export const FOREHEAD_TURN_STEPS = ['ask', 'guess'] as const;
export type ForeheadTurnStep = (typeof FOREHEAD_TURN_STEPS)[number];

export interface ForeheadMatch {
  readonly themes: readonly ForeheadTheme[];
  readonly startedAt: number;
  /** Every participant by ascending seat. */
  readonly players: readonly ForeheadPlayer[];
  /** The turn ring: seats ascending, rotated so the drawn first seat stands at index 0. */
  readonly order: readonly number[];
  /** Index of the acting seat in `order`. */
  readonly cursor: number;
  readonly lap: number;
  /** Changes with every new turn, also when the same seat acts again. */
  readonly turnSequence: number;
  /** Where the acting seat stands in its turn. */
  readonly step: ForeheadTurnStep;
}

export interface ForeheadResultRow extends ForeheadProgress {
  readonly seat: number;
  readonly userId: string | null;
  readonly profile: RoomSeatProfile | null;
  readonly cardId: string;
  readonly wrongCount: number;
  /** Competition rank among the solved seats (1, 1, 3); null for everyone else. */
  readonly rank: number | null;
}

/** The terminal facts, frozen once; later seat changes never touch them. */
export interface ForeheadResult {
  readonly themes: readonly ForeheadTheme[];
  readonly startedAt: number;
  readonly endedAt: number;
  readonly rows: readonly ForeheadResultRow[];
}

export type ForeheadPhase =
  | {
      readonly kind: 'lobby';
      /** The previous game stopped because nobody was left and nobody had guessed. */
      readonly endedWithoutSolver: boolean;
    }
  | { readonly kind: 'playing'; readonly match: ForeheadMatch }
  | { readonly kind: 'ended'; readonly result: ForeheadResult };

export const FOREHEAD_PHASES = ['lobby', 'playing', 'ended'] as const;
export type ForeheadPhaseKind = (typeof FOREHEAD_PHASES)[number];

/** Room facts shared by the authoritative state and every network view. */
export interface ForeheadRoomBase extends BaseGameState<typeof FOREHEAD_GAME_TYPE> {
  readonly config: ForeheadConfig;
  readonly roster: RosterMap<RoomHumanSeat>;
  /** 0 before the first game; each start adds one and a reset keeps it. */
  readonly gameSequence: number;
}

export interface ForeheadState extends ForeheadRoomBase {
  readonly phase: ForeheadPhase;
  readonly phaseRevision: number;
  /** 终局结算 effect 恰好发出一次的标记。 */
  readonly xpSettled: boolean;
}

/** Returns the seat held by a user, or null when they hold no seat. */
export function getForeheadUserSeat(room: ForeheadRoomBase, userId: string): number | null {
  return findRosterSeatByUserId(room.roster, room.config.numberOfPlayers, userId);
}

/** Counts occupied seats (real humans plus bots). */
export function getForeheadOccupiedSeatCount(room: ForeheadRoomBase): number {
  return countOccupiedSeats(room.roster);
}
