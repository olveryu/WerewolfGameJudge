/** Public pure Forehead API for transport, persistence and the client game module. */

export { isBotSeat } from '../../platform/room/seating';
export type {
  ForeheadCommand,
  ForeheadInternalCommand,
  ForeheadPublicCommand,
  ForeheadTurnCommand,
} from './commands/types';
export {
  FOREHEAD_THEMES,
  type ForeheadCard,
  type ForeheadTheme,
  getForeheadCard,
  getForeheadDeck,
} from './domain/cards';
export { getForeheadCompletionRoundId } from './domain/completion';
export {
  FOREHEAD_REASONS,
  type ForeheadDecision,
  type ForeheadEffect,
  type ForeheadEvent,
} from './domain/decision';
export {
  type ForeheadSeatStatus,
  getForeheadPenalty,
  getForeheadSeatStatus,
} from './domain/progress';
export { isForeheadCountedRow, isForeheadTestGame } from './domain/result';
export { projectForeheadStateForUser } from './domain/visibility';
export { decideForeheadCommand, foreheadEngine } from './engine';
export {
  type ForeheadCompletionPayload,
  foreheadCompletionPayloadSchema,
  type ForeheadPublicStats,
  parseForeheadPublicStats,
} from './publicStats';
export { FOREHEAD_STATE_CODEC } from './state/codec';
export { foreheadThemesSchema } from './state/schemas';
export {
  DEFAULT_FOREHEAD_CONFIG,
  FOREHEAD_CANDIDATE_COUNT,
  FOREHEAD_CONFIG_SCHEMA,
  FOREHEAD_GAME_TYPE,
  FOREHEAD_MAX_PLAYERS,
  FOREHEAD_MIN_PLAYERS,
  type ForeheadConfig,
  type ForeheadPhaseKind,
  type ForeheadResult,
  type ForeheadResultRow,
  type ForeheadState,
  type ForeheadTurnStep,
  getForeheadOccupiedSeatCount,
  getForeheadUserSeat,
} from './state/types';
export type {
  ForeheadBoard,
  ForeheadBoardSeat,
  ForeheadIdentity,
  ForeheadSeatPanel,
  ForeheadSelfView,
  ForeheadView,
} from './state/view';

/** Allowlisted public stages shared by the client and Worker. */
export const FOREHEAD_ASSISTANT_PHASES = {
  lobby: '等待开局',
  playing: '提问与猜牌',
  ended: '本局结束',
} as const;
