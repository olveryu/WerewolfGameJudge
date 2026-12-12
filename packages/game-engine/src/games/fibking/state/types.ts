/** Authoritative compact state for FibKing rooms. */

import type { GameConfigSchema } from '../../../platform/config/configSchema';
import {
  ADULT_WORDS_FIELD,
  DEFAULT_INCLUDES_ADULT_WORDS,
  isValidConfig,
} from '../../../platform/config/configSchema';
import type { FibKingGameType } from '../../../platform/protocol/gameTypes';
import type { BaseGameState } from '../../../platform/protocol/roomSnapshot';
import type { HostRevelation } from '../../../platform/room/hostReveal';
import {
  buildRosterViewingParticipants,
  type IdentityViewingParticipant,
} from '../../../platform/room/identityViewing';
import type { RoomProfileUpdate, RoomSeatProfile } from '../../../platform/room/roster';
import {
  countOccupiedSeats,
  isRoomFull,
  type RosterMap,
  type SeatOccupant,
} from '../../../platform/room/seating';

export const FIB_MIN_PLAYERS = 4;
export const FIB_DEFAULT_PLAYERS = 8;
export const FIB_MAX_PLAYERS = 20;
export const FIB_USED_WORD_LIMIT = 50;
export const FIB_WORD_MIN_LENGTH = 2;
export const FIB_WORD_MAX_LENGTH = 12;
export const FIB_DEFINITION_FIELD_MIN_LENGTH = 12;
export const FIB_DEFINITION_FIELD_MAX_LENGTH = 100;
export const FIB_WORD_SOURCES = ['gemini', 'local'] as const;
export const FIB_PREPARATION_STAGES = {
  queued: 'queued',
  selecting: 'selecting',
  finalizing: 'finalizing',
} as const;
export const FIB_PREPARATION_FAILURE_CODES = ['selectionFailed', 'inventoryExhausted'] as const;

export type FibPhase =
  'lobby' | 'preparing' | 'preparationFailed' | 'viewing' | 'ongoing' | 'ended';
/** Every round deals each of these roles: one guesser, one honest player, the rest fibbers. */
export const FIB_ROLES = ['guesser', 'honest', 'fibber'] as const;
export type FibRole = (typeof FIB_ROLES)[number];
export type FibWordSource = (typeof FIB_WORD_SOURCES)[number];
export type FibPreparationStage =
  (typeof FIB_PREPARATION_STAGES)[keyof typeof FIB_PREPARATION_STAGES];
export type FibPreparationFailureCode = (typeof FIB_PREPARATION_FAILURE_CODES)[number];

const FIB_WORD_PATTERN = /^\p{Script=Han}+$/u;
const FIB_DEFINITION_PATTERN = /^(?=.*\p{Script=Han})[\p{Script=Han}\p{N}\p{P}\p{Zs}]+$/u;

export function isFibWordSource(value: unknown): value is FibWordSource {
  return FIB_WORD_SOURCES.some((source) => source === value);
}

export function isFibPreparationStage(value: unknown): value is FibPreparationStage {
  return Object.values(FIB_PREPARATION_STAGES).some((stage) => stage === value);
}

export function isFibPreparationFailureCode(value: unknown): value is FibPreparationFailureCode {
  return FIB_PREPARATION_FAILURE_CODES.some((failureCode) => failureCode === value);
}

export function isValidFibWord(value: string): boolean {
  return (
    value.trim() === value &&
    value.length >= FIB_WORD_MIN_LENGTH &&
    value.length <= FIB_WORD_MAX_LENGTH &&
    FIB_WORD_PATTERN.test(value)
  );
}

export function isValidFibDefinitionField(value: string): boolean {
  return (
    value.trim() === value &&
    value.length >= FIB_DEFINITION_FIELD_MIN_LENGTH &&
    value.length <= FIB_DEFINITION_FIELD_MAX_LENGTH &&
    FIB_DEFINITION_PATTERN.test(value)
  );
}

export function isValidFibPlayerCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= FIB_MIN_PLAYERS && value <= FIB_MAX_PLAYERS;
}

export type FibSeatProfile = RoomSeatProfile;

export type FibProfileUpdate = RoomProfileUpdate;

export interface FibHumanSeat extends SeatOccupant {
  readonly profile: FibSeatProfile;
}

export interface FibRoleAssignment {
  readonly guesserSeat: number;
  readonly honestSeat: number;
}

export interface PendingFibRound {
  readonly roundId: string;
  readonly requestedAt: number;
  readonly stage: FibPreparationStage;
}

export interface FibPreparationFailure {
  readonly roundId: string;
  readonly requestedAt: number;
  readonly failedAt: number;
  readonly failureCode: FibPreparationFailureCode;
}

export interface FibWordDefinition {
  readonly coreMeaning: string;
  readonly usageNote: string;
}

export interface FibRound {
  readonly roundId: string;
  readonly word: string;
  readonly definition: FibWordDefinition;
  readonly source: FibWordSource;
  readonly roles: FibRoleAssignment;
  /** 已查看本轮身份的座位（身份查看协议）；机器人由房主脚手架动作标记。 */
  readonly viewedSeats: readonly number[];
  /** 大聪明已点选并公开身份的座位（房主揭示记录，平台 hostReveal）。 */
  readonly guesses: readonly HostRevelation<FibRole>[];
}

interface FibStateBase extends BaseGameState<FibKingGameType> {
  readonly config: FibConfig;
  readonly roster: RosterMap<FibHumanSeat>;
  readonly usedWords: readonly string[];
}

export interface FibLobbyState extends FibStateBase {
  readonly phase: 'lobby';
  readonly pendingRound: null;
  readonly preparationFailure: null;
  readonly round: null;
}

export interface FibPreparingState extends FibStateBase {
  readonly phase: 'preparing';
  readonly pendingRound: PendingFibRound;
  readonly preparationFailure: null;
  readonly round: null;
}

export interface FibPreparationFailedState extends FibStateBase {
  readonly phase: 'preparationFailed';
  readonly pendingRound: null;
  readonly preparationFailure: FibPreparationFailure;
  readonly round: null;
}

export interface FibViewingState extends FibStateBase {
  readonly phase: 'viewing';
  readonly pendingRound: null;
  readonly preparationFailure: null;
  readonly round: FibRound;
}

export interface FibOngoingState extends FibStateBase {
  readonly phase: 'ongoing';
  readonly pendingRound: null;
  readonly preparationFailure: null;
  readonly round: FibRound;
}

export interface FibEndedState extends FibStateBase {
  readonly phase: 'ended';
  readonly pendingRound: null;
  readonly preparationFailure: null;
  readonly round: FibRound;
}

export type FibState =
  | FibLobbyState
  | FibPreparingState
  | FibPreparationFailedState
  | FibViewingState
  | FibOngoingState
  | FibEndedState;

export interface FibConfig {
  readonly numberOfPlayers: number;
  readonly includesAdultWords: boolean;
}

export const DEFAULT_FIB_CONFIG: FibConfig = {
  numberOfPlayers: FIB_DEFAULT_PLAYERS,
  includesAdultWords: DEFAULT_INCLUDES_ADULT_WORDS,
};

export const FIB_CONFIG_SCHEMA: GameConfigSchema<FibConfig> = {
  fields: {
    numberOfPlayers: {
      kind: 'count',
      label: '玩家人数',
      hint: '1 位大聪明、1 位老实人，其余玩家都是瞎掰王。',
      min: FIB_MIN_PLAYERS,
      max: FIB_MAX_PLAYERS,
    },
    includesAdultWords: ADULT_WORDS_FIELD,
  },
  defaults: DEFAULT_FIB_CONFIG,
  validate: () => null,
};

/** Checks supported lobby settings without replacing invalid values. */
export function isValidFibConfig(config: FibConfig): boolean {
  return isValidConfig(FIB_CONFIG_SCHEMA, config);
}

export function getFibRole(roles: FibRoleAssignment, seat: number): FibRole {
  if (seat === roles.guesserSeat) return 'guesser';
  if (seat === roles.honestSeat) return 'honest';
  return 'fibber';
}

export function getFibOccupiedSeatCount(state: FibState): number {
  return countOccupiedSeats(state.roster);
}

export function isFibRoomFull(state: FibState): boolean {
  return isRoomFull(state.roster, state.config.numberOfPlayers);
}

/** Identity Viewing Protocol participants: every occupied seat with its bot flag. */
export function getFibViewingParticipants(state: FibState): readonly IdentityViewingParticipant[] {
  return buildRosterViewingParticipants(state.roster, state.config.numberOfPlayers);
}
