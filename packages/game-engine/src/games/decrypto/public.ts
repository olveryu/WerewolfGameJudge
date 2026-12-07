/** Public pure Decrypto API for transport, persistence and the client game module. */

export { getBotSeats, isBotOccupant, isBotSeat } from '../../platform/room/seating';
export type {
  DecryptoCommand,
  DecryptoInternalCommand,
  DecryptoPublicCommand,
} from './commands/types';
export {
  DECRYPTO_REASONS,
  type DecryptoDecision,
  type DecryptoEffect,
  type DecryptoEvent,
} from './domain/decision';
export { type DecryptoEnding, type DecryptoMarkTally, getDecryptoEnding } from './domain/ending';
export {
  type DecryptoSeatView,
  type DecryptoViewModel,
  getDecryptoViewModel,
  isDecryptoResultRevealed,
  projectDecryptoStateForUser,
  projectDecryptoViewForSeat,
} from './domain/visibility';
export { decideDecryptoCommand, decryptoEngine, getDecryptoLifecycle } from './engine';
export {
  type DecryptoCompletionPayload,
  decryptoCompletionPayloadSchema,
  type DecryptoPublicStats,
  parseDecryptoPublicStats,
} from './publicStats';
export { DECRYPTO_STATE_CODEC, DECRYPTO_VIEW_CODEC } from './state/codec';
export { parseDecryptoConfig, parseDecryptoState } from './state/parseState';
export {
  DECRYPTO_CODE_LENGTH,
  DECRYPTO_CODES,
  DECRYPTO_CONFIG_SCHEMA,
  DECRYPTO_DEFAULT_PLAYERS,
  DECRYPTO_FIRST_INTERCEPT_ROUND,
  DECRYPTO_GAME_TYPE,
  DECRYPTO_KEYWORD_COUNT,
  DECRYPTO_MARK_LIMIT,
  DECRYPTO_MAX_PLAYERS,
  DECRYPTO_MAX_ROUNDS,
  DECRYPTO_MIN_PLAYERS,
  DECRYPTO_PHASES,
  DECRYPTO_REVEAL_INTERVAL_MS,
  DECRYPTO_TEAMS,
  type DecryptoAssignments,
  type DecryptoClueTriple,
  type DecryptoCode,
  type DecryptoConfig,
  type DecryptoEncryptors,
  type DecryptoGame,
  type DecryptoHistoryEntry,
  type DecryptoHumanSeat,
  type DecryptoKeywords,
  type DecryptoKeywordSets,
  type DecryptoOutcome,
  type DecryptoPhase,
  type DecryptoPhaseKind,
  type DecryptoState,
  type DecryptoTeam,
  DEFAULT_DECRYPTO_CONFIG,
  getDecryptoOccupiedSeatCount,
  getDecryptoUserSeat,
  isDecryptoOccupiedSeat,
  isValidDecryptoConfig,
} from './state/types';
export {
  type DecryptoSubmissions,
  type DecryptoTeamSubmission,
  type DecryptoView,
  getDecryptoSubmissions,
  parseDecryptoView,
} from './state/view';
export { DECRYPTO_WORD_CATEGORY_CATALOG, type DecryptoWordCategory } from './wordCategories';
