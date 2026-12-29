/** Public pure API for the Pictionary game module. */

export {
  getDrawingReplayDuration as getPictionaryReplayDuration,
  DRAWING_REPLAY_SCHEMA as PICTIONARY_DRAWING_REPLAY_SCHEMA,
  type DrawingReplay as PictionaryDrawingReplay,
} from '../../platform/drawing/replay';
export { getBotSeats, isBotOccupant, isBotSeat } from '../../platform/room/seating';
export type {
  PictionaryCommand,
  PictionaryCommandInput,
  PictionaryInternalCommand,
  PictionaryPublicCommand,
  PictionaryTaskIdentity,
} from './commands/types';
export { createPictionaryCommand } from './commands/types';
export {
  REASON_PICTIONARY_CONFIG_INVALID,
  REASON_PICTIONARY_GALLERY_MANUAL,
  REASON_PICTIONARY_OCCUPIED_SEAT_OUT_OF_RANGE,
  REASON_PICTIONARY_PHASE_EXPIRED,
  REASON_PICTIONARY_PHASE_INVALID,
  REASON_PICTIONARY_PHASE_NOT_EXPIRED,
  REASON_PICTIONARY_ROOM_NOT_FULL,
  REASON_PICTIONARY_TASK_INVALID,
  REASON_PICTIONARY_TEXT_INVALID,
  REASON_PICTIONARY_UPLOAD_EXPIRED,
  REASON_PICTIONARY_UPLOAD_INVALID,
} from './domain/reasons';
export { getPictionaryTaskForSeat, projectPictionaryStateForUser } from './domain/visibility';
export type { PictionaryEffect } from './effects/types';
export {
  decidePictionaryCommand,
  getPictionaryLifecycle,
  type PictionaryEngine,
  pictionaryEngine,
} from './engine';
export {
  parsePictionaryPublicStats,
  type PictionaryCompletionPayload,
  pictionaryCompletionPayloadSchema,
  type PictionaryCompletionStatsFact,
  type PictionaryPublicStats,
  pictionaryPublicStatsSchema,
} from './publicStats';
export { PICTIONARY_STATE_CODEC } from './state/codec';
export { parsePictionaryState } from './state/parseState';
export {
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryExpectedKind,
  getPictionaryOccupiedSeatCount,
  getPictionaryRelayStepCount,
  getPictionaryTextGraphemeCount,
  getPictionaryUserSeat,
  hasPictionaryForbiddenControlCharacter,
  isPictionaryFinalStep,
  isPictionaryRoomFull,
  isValidPictionaryConfig,
  isValidPictionaryText,
  PICTIONARY_CONFIG_SCHEMA,
  PICTIONARY_DEFAULT_PLAYERS,
  PICTIONARY_DRAWING_HEIGHT,
  PICTIONARY_DRAWING_MAX_BYTES,
  PICTIONARY_DRAWING_WIDTH,
  PICTIONARY_GALLERY_ITEM_DURATIONS,
  PICTIONARY_MAX_PLAYERS,
  PICTIONARY_MIN_PLAYERS,
  PICTIONARY_TEXT_MAX_LENGTH,
  PICTIONARY_TRANSITION_DURATIONS,
  type PictionaryChain,
  type PictionaryConfig,
  type PictionaryDrawingEntry,
  type PictionaryDrawingReservation,
  type PictionaryEntry,
  type PictionaryExpectedEntryKind,
  type PictionaryGalleryItemDuration,
  type PictionaryGalleryState,
  type PictionaryHumanSeat,
  type PictionaryMedia,
  type PictionaryMissedEntry,
  type PictionaryPhase,
  type PictionaryProfileUpdate,
  type PictionarySeatProfile,
  type PictionaryState,
  type PictionaryTask,
  type PictionaryTextEntry,
  type PictionaryTransitionDuration,
} from './state/types';

/** Allowlisted public stages shared by the client and Worker. */
export const PICTIONARY_ASSISTANT_PHASES = {
  lobby: '等待开局',
  dealing: '分发题目',
  transition: '换棒',
  gallery: '揭晓回放',
  ended: '本局结束',
  opening: '出题',
  drawing: '画画',
  text: '猜词',
} as const;
