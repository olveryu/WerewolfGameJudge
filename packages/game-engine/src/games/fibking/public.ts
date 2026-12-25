/** Public pure API for the FibKing game module. */

export { buildPreparationFailureCommand } from '../../platform/room/preparation';
export { getBotSeats, isBotOccupant, isBotSeat } from '../../platform/room/seating';
export type {
  FibCommand,
  FibCompleteRoundCommand,
  FibFailPreparationCommand,
  FibInternalCommand,
  FibPublicCommand,
  FibUpdatePreparationStageCommand,
} from './commands/types';
export {
  REASON_FIB_NOT_ALL_VIEWED,
  REASON_FIB_OCCUPIED_SEAT_OUT_OF_RANGE,
  REASON_FIB_PLAYER_COUNT_INVALID,
  REASON_FIB_PREPARATION_STAGE_INVALID,
  REASON_FIB_ROUND_ALREADY_ONGOING,
  REASON_FIB_ROUND_MISMATCH,
  REASON_FIB_ROUND_NOT_FULL,
  REASON_FIB_ROUND_NOT_ONGOING,
  REASON_FIB_ROUND_NOT_PREPARING,
  REASON_FIB_ROUND_NOT_VIEWING,
  REASON_FIB_ROUND_SEAT_ALREADY_GUESSED,
  REASON_FIB_WORD_INVALID,
  REASON_FIB_WORD_REUSED,
} from './domain/reasons';
export { assignFibRoles } from './domain/roles';
export {
  type FibEndedRoundView,
  type FibOngoingRoundView,
  type FibRoundView,
  type FibViewingRoundView,
  getFibRoundView,
  getFibUserSeat,
} from './domain/visibility';
export type { FibEffect, FibRecordWordUsageEffect, FibSelectWordEffect } from './effects/types';
export { decideFibCommand, type FibEngine, fibEngine, getFibLifecycle } from './engine';
export {
  type FibCompletionPayload,
  type FibCompletionStatsFact,
  fibkingCompletionPayloadSchema,
  type FibPublicStats,
  fibPublicStatsSchema,
  parseFibPublicStats,
} from './publicStats';
export { FIB_STATE_CODEC } from './state/codec';
export { parseFibState } from './state/parseState';
export {
  DEFAULT_FIB_CONFIG,
  FIB_CONFIG_SCHEMA,
  FIB_DEFAULT_PLAYERS,
  FIB_DEFINITION_FIELD_MAX_LENGTH,
  FIB_DEFINITION_FIELD_MIN_LENGTH,
  FIB_MAX_PLAYERS,
  FIB_MIN_PLAYERS,
  FIB_PREPARATION_FAILURE_CODES,
  FIB_PREPARATION_STAGES,
  FIB_ROLES,
  FIB_USED_WORD_LIMIT,
  FIB_WORD_MAX_LENGTH,
  FIB_WORD_MIN_LENGTH,
  FIB_WORD_SOURCES,
  type FibConfig,
  type FibEndedState,
  type FibHumanSeat,
  type FibLobbyState,
  type FibOngoingState,
  type FibPhase,
  type FibPreparationFailedState,
  type FibPreparationFailure,
  type FibPreparationFailureCode,
  type FibPreparationStage,
  type FibPreparingState,
  type FibProfileUpdate,
  type FibRole,
  type FibRoleAssignment,
  type FibRound,
  type FibSeatProfile,
  type FibState,
  type FibWordDefinition,
  type FibWordSource,
  getFibOccupiedSeatCount,
  getFibRole,
  getFibViewingParticipants,
  isFibPreparationFailureCode,
  isFibPreparationStage,
  isFibRoomFull,
  isFibWordSource,
  isValidFibConfig,
  isValidFibDefinitionField,
  isValidFibPlayerCount,
  isValidFibWord,
  type PendingFibRound,
} from './state/types';

/** Allowlisted public stages shared by the client and Worker. */
export const FIB_ASSISTANT_PHASES = {
  lobby: '等待开局',
  preparing: '准备题目',
  preparationFailed: '准备失败',
  viewing: '查看身份',
  ongoing: '描述与指认',
  ended: '公布答案',
} as const;
