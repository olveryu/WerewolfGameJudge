/** Public pure DrawGuess API for transport, persistence and the client game module. */

export { getBotSeats, isBotOccupant, isBotSeat } from '../../platform/room/seating';
export type {
  DrawGuessCommand,
  DrawGuessInternalCommand,
  DrawGuessPublicCommand,
} from './commands/types';
export { DRAWGUESS_REASONS, type DrawGuessEffect } from './domain/decision';
export { isValidGuessText } from './domain/rules';
export {
  type DrawGuessView,
  type DrawGuessViewModel,
  getDrawGuessViewModel,
  projectDrawGuessStateForUser,
} from './domain/visibility';
export {
  decideDrawGuessCommand,
  drawGuessEngine,
  drawGuessHintDeadline,
  expiringPhaseDeadlineAt,
  getDrawGuessLifecycle,
} from './engine';
export {
  type DrawGuessCompletionPayload,
  drawGuessCompletionPayloadSchema,
  type DrawGuessCompletionStatsFact,
  type DrawGuessPublicStats,
  drawGuessPublicStatsSchema,
  parseDrawGuessPublicStats,
} from './publicStats';
export { DRAWGUESS_STATE_CODEC } from './state/codec';
export { createDrawingDelta, decodeDrawingDelta } from './state/drawingDelta';
export { parseDrawGuessState } from './state/parseState';
export {
  DEFAULT_DRAWGUESS_CONFIG,
  DRAWGUESS_ALL_GUESSED_REMAINING_SECONDS,
  DRAWGUESS_CONFIG_SCHEMA,
  DRAWGUESS_DRAWER_FLAT_AFTER_FIRST,
  DRAWGUESS_DRAWER_ROUND_CAP,
  DRAWGUESS_DRAWING_DURATION_SECONDS,
  DRAWGUESS_FIRST_GUESS_REMAINING_CAP_SECONDS,
  DRAWGUESS_GUESS_BASE_SCORE,
  DRAWGUESS_GUESS_SPEED_BONUS_MAX,
  DRAWGUESS_HINT_REVEAL_INTERVAL_SECONDS,
  DRAWGUESS_MAX_PLAYERS,
  DRAWGUESS_MIN_PLAYERS,
  DRAWGUESS_REACTIONS,
  DRAWGUESS_ROUND_END_SECONDS,
  DRAWGUESS_ROUNDS_PER_DRAWER,
  DRAWGUESS_WORD_CHOICE_COUNT,
  DRAWGUESS_WORD_SELECT_SECONDS,
  type DrawGuessConfig,
  type DrawGuessDrawingReservation,
  type DrawGuessMedia,
  type DrawGuessPhase,
  type DrawGuessReaction,
  type DrawGuessState,
  type DrawGuessStroke,
  type DrawGuessTurnRecord,
  type DrawGuessWordChoice,
  getDrawGuessOccupiedSeatCount,
  getDrawGuessParticipantUserIds,
  getDrawGuessRealHumanCount,
  getDrawGuessTotalTurns,
  getDrawGuessUserSeat,
} from './state/types';

/** Allowlisted public stages shared by the client and Worker. */
export const DRAWGUESS_ASSISTANT_PHASES = {
  lobby: '等待开局',
  wordSelect: '画手选词',
  drawing: '作画与猜词',
  roundEnd: '本轮揭晓',
  ended: '本局结束',
} as const;
