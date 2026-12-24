/** Public pure Drawbluff API for transport, persistence and the client game module. */

export { getBotSeats, isBotOccupant, isBotSeat } from '../../platform/room/seating';
export type {
  DrawbluffCommand,
  DrawbluffInternalCommand,
  DrawbluffPublicCommand,
} from './commands/types';
export {
  DRAWBLUFF_REASONS,
  type DrawbluffDecision,
  type DrawbluffEffect,
  type DrawbluffEvent,
} from './domain/decision';
export { DRAWBLUFF_WORD_CHOICE_COUNT, type DrawbluffMedia } from './domain/match';
export type { DrawbluffMatchView } from './domain/matchView';
export { DRAWBLUFF_ANSWER_MAX_LENGTH, DRAWBLUFF_POINTS } from './domain/rules';
export {
  type DrawbluffSeatView,
  type DrawbluffViewModel,
  getDrawbluffViewModel,
  projectDrawbluffStateForUser,
} from './domain/visibility';
export {
  decideDrawbluffCommand,
  drawbluffEngine,
  endDrawbluffGame,
  getDrawbluffLifecycle,
} from './engine';
export {
  type DrawbluffCompletionPayload,
  drawbluffCompletionPayloadSchema,
  type DrawbluffPublicStats,
  parseDrawbluffPublicStats,
} from './publicStats';
export { DRAWBLUFF_STATE_CODEC, DRAWBLUFF_VIEW_CODEC } from './state/codec';
export { parseDrawbluffState } from './state/parseState';
export {
  DEFAULT_DRAWBLUFF_CONFIG,
  DRAWBLUFF_CONFIG_SCHEMA,
  DRAWBLUFF_DEFAULT_PLAYERS,
  DRAWBLUFF_GAME_TYPE,
  DRAWBLUFF_MAX_PLAYERS,
  DRAWBLUFF_MIN_PLAYERS,
  DRAWBLUFF_PHASES,
  DRAWBLUFF_ROUNDS,
  type DrawbluffConfig,
  type DrawbluffHumanSeat,
  type DrawbluffPhase,
  type DrawbluffPhaseKind,
  type DrawbluffState,
  getDrawbluffOccupiedSeatCount,
  getDrawbluffUserSeat,
  isDrawbluffOccupiedSeat,
  isValidDrawbluffConfig,
} from './state/types';
export { type DrawbluffView, parseDrawbluffView } from './state/view';

/** Allowlisted public stages shared by the client and Worker. */
export const DRAWBLUFF_ASSISTANT_PHASES = {
  lobby: '等待开局',
  waitingWords: '准备题目',
  wordError: '准备失败',
  wordSelect: '选题',
  drawing: '作画',
  writing: '编写假答案',
  voting: '投票',
  reveal: '揭晓答案',
  ended: '本局结束',
} as const;
