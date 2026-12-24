/** Public pure Story Relay API for transport, persistence and the client game module. */

export { getBotSeats, isBotOccupant, isBotSeat } from '../../platform/room/seating';
export type {
  StoryRelayCommand,
  StoryRelayInternalCommand,
  StoryRelayPublicCommand,
  StoryRelayTaskIdentity,
} from './commands/types';
export { STORY_RELAY_REASONS, type StoryRelayEffect } from './domain/decision';
export {
  getStoryRelayTaskForSeat,
  matchesStoryRelayPrompt,
  projectStoryRelayStateForUser,
} from './domain/relay';
export { decideStoryRelayCommand, getStoryRelayLifecycle, storyRelayEngine } from './engine';
export {
  parseStoryRelayPublicStats,
  type StoryRelayCompletionPayload,
  storyRelayCompletionPayloadSchema,
  type StoryRelayCompletionStatsFact,
  type StoryRelayPublicStats,
  storyRelayPublicStatsSchema,
} from './publicStats';
export { STORY_RELAY_STATE_CODEC, STORY_RELAY_VIEW_CODEC } from './state/codec';
export { parseStoryRelayState } from './state/parseState';
export {
  DEFAULT_STORY_RELAY_CONFIG,
  getStoryRelayOccupiedSeatCount,
  getStoryRelayTextGraphemeCount,
  getStoryRelayUserSeat,
  isValidStoryRelayConfig,
  isValidStoryRelayText,
  STORY_RELAY_CONFIG_SCHEMA,
  STORY_RELAY_GALLERY_DURATIONS,
  STORY_RELAY_GAME_TYPE,
  STORY_RELAY_MAX_PLAYERS,
  STORY_RELAY_MIN_PLAYERS,
  STORY_RELAY_TEXT_MAX_CODE_UNITS,
  STORY_RELAY_TEXT_MAX_LENGTH,
  STORY_RELAY_TRANSITION_DURATIONS,
  type StoryRelayChain,
  type StoryRelayConfig,
  type StoryRelayEntry,
  type StoryRelayGallery,
  type StoryRelayHumanSeat,
  type StoryRelayState,
  type StoryRelayTask,
  truncateStoryRelayText,
} from './state/types';

/** Allowlisted public stages shared by the client and Worker. */
export const STORY_RELAY_ASSISTANT_PHASES = {
  lobby: '等待开局',
  dealing: '分发题目',
  transition: '换棒',
  gallery: '揭晓回放',
  ended: '本局结束',
  opening: '写开头',
  writing: '续写',
} as const;
