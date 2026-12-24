/** Public Undercover module contract; domain implementation remains package-private. */

export { buildPreparationFailureCommand } from '../../platform/room/preparation';
export { getBotSeats, isBotOccupant, isBotSeat } from '../../platform/room/seating';
export type {
  UndercoverCommand,
  UndercoverInternalCommand,
  UndercoverPublicCommand,
} from './commands/types';
export { UNDERCOVER_REASONS } from './domain/decision';
export type { UndercoverEffect, UndercoverEvent } from './domain/events';
export {
  getUndercoverRoleCounts,
  getUndercoverWinner,
  UNDERCOVER_BLANK_MIN_PLAYERS,
  UNDERCOVER_BLANK_WIN_TOTAL_SURVIVORS,
  UNDERCOVER_DEFAULT_PLAYERS,
  UNDERCOVER_MAX_PLAYERS,
  UNDERCOVER_MIN_PLAYERS,
  UNDERCOVER_ROLE_NAMES,
  UNDERCOVER_ROLES,
  UNDERCOVER_TIERS,
  type UndercoverRole,
  type UndercoverRoleCounts,
  type UndercoverTier,
} from './domain/rules';
export { getUndercoverWordCard, type UndercoverWordCard } from './domain/visibility';
export { type UndercoverEngine, undercoverEngine } from './engine';
export {
  parseUndercoverPublicStats,
  type UndercoverCompletionPayload,
  undercoverCompletionPayloadSchema,
  type UndercoverCompletionStatsFact,
  type UndercoverPublicStats,
  undercoverPublicStatsSchema,
} from './publicStats';
export { UNDERCOVER_STATE_CODEC } from './state/codec';
export { isValidUndercoverWordPair } from './state/normalize';
export {
  DEFAULT_UNDERCOVER_CONFIG,
  getUndercoverOccupiedSeatCount,
  getUndercoverParticipantUserIds,
  getUndercoverUserSeat,
  getUndercoverViewingParticipants,
  isUndercoverSeat,
  isValidUndercoverConfig,
  UNDERCOVER_CONFIG_SCHEMA,
  type UndercoverConfig,
  type UndercoverHumanSeat,
  type UndercoverPreparationFailure,
  type UndercoverRound,
  type UndercoverState,
  type UndercoverWordPair,
} from './state/types';

/** Allowlisted public stages shared by the client and Worker. */
export const UNDERCOVER_ASSISTANT_PHASES = {
  lobby: '等待开局',
  preparing: '准备题目',
  preparationFailed: '准备失败',
  viewing: '查看词卡',
  ongoing: '描述与投票',
  ended: '本局结束',
} as const;
