/** Public pure Avalon API for transport, persistence and the client game module. */

export type { AudioEffect } from '../../platform/audio';
export { getBotSeats, isBotOccupant, isBotSeat } from '../../platform/room/seating';
export {
  type AvalonAssistantAsk,
  avalonAssistantAskSchema,
  type AvalonAssistantContext,
  avalonAssistantContextSchema,
  avalonAssistantRequestSchema,
  buildAvalonAssistantContext,
} from './assistant/context';
export { avalonActionId } from './commands/actionId';
export type { AvalonCommand, AvalonInternalCommand, AvalonPublicCommand } from './commands/types';
export {
  AVALON_REASONS,
  type AvalonDecision,
  type AvalonEffect,
  type AvalonEvent,
  teamSizeReason,
} from './domain/decision';
export {
  AVALON_NIGHT_STEP_DEFINITIONS,
  AVALON_NIGHT_VIEW_ACTION_KEY,
  describeAvalonStepConfirmation,
  getAvalonNightParticipants,
  hasViewedNightStep,
} from './domain/nightSteps';
export {
  buildAvalonNightInfo,
  getAvalonFailsNeeded,
  getAvalonLadyInitialHolderSeat,
  getAvalonQuestSize,
  isAvalonBoardCompositionValid,
  nextAvalonLeaderSeat,
} from './domain/rules';
export {
  type AvalonCurrentProposalView,
  type AvalonLadyCheckRecordView,
  type AvalonLadyCheckResultView,
  type AvalonLadyView,
  type AvalonLastVoteResultView,
  type AvalonProposalRecordView,
  type AvalonQuestHistoryView,
  type AvalonRoundRecordView,
  type AvalonSeatView,
  type AvalonViewModel,
  getAvalonViewModel,
} from './domain/visibility';
export { avalonEngine, decideAvalonCommand, getAvalonLifecycle } from './engine';
export {
  type AvalonCompletionPayload,
  avalonCompletionPayloadSchema,
  type AvalonCompletionStatsFact,
  type AvalonPublicStats,
  avalonPublicStatsSchema,
  parseAvalonPublicStats,
} from './publicStats';
export { AVALON_STATE_CODEC, AVALON_VIEW_CODEC } from './state/codec';
export { parseAvalonState } from './state/parseState';
export { getAvalonRoleDisplayName } from './state/roleNames';
export {
  AVALON_BOARDS,
  AVALON_CONFIG_SCHEMA,
  AVALON_DEFAULT_VETO_LIMIT,
  AVALON_DEFAULT_VOTE_MODE,
  AVALON_DOUBLE_FAIL_QUEST_ROUND,
  AVALON_DOUBLE_FAILS_NEEDED,
  AVALON_END_REASONS,
  AVALON_FOURTH_QUEST_DOUBLE_FAIL_MIN_PLAYERS,
  AVALON_GAME_TYPE,
  AVALON_LADY_MIN_PLAYERS,
  AVALON_LADY_ROUNDS,
  AVALON_MAX_PLAYERS,
  AVALON_MIN_PLAYERS,
  AVALON_NIGHT_STEPS,
  AVALON_PHASES,
  AVALON_PLAYER_COUNTS,
  AVALON_QUEST_COUNT,
  AVALON_QUEST_ROUNDS,
  AVALON_QUEST_SIZES,
  AVALON_QUESTS_TO_WIN,
  AVALON_ROLES,
  AVALON_VETO_LIMIT_MAX,
  AVALON_VETO_LIMIT_MIN,
  AVALON_VOTE_MODES,
  type AvalonBallot,
  type AvalonConfig,
  type AvalonEndReason,
  type AvalonHumanSeat,
  type AvalonLadyCheckRecord,
  type AvalonLastVoteResult,
  type AvalonNightInfo,
  type AvalonNightStep,
  type AvalonPhase,
  type AvalonPhaseKind,
  type AvalonPlay,
  type AvalonPlayerCount,
  type AvalonProposalRecord,
  type AvalonQuestHistoryEntry,
  type AvalonQuestRecord,
  type AvalonQuestRound,
  type AvalonRoleId,
  type AvalonRoundRecord,
  type AvalonState,
  type AvalonVoteMode,
  DEFAULT_AVALON_CONFIG,
  getAvalonOccupiedSeatCount,
  getAvalonRealHumanCount,
  getAvalonUserSeat,
  getAvalonViewingParticipants,
  isAvalonEvilRole,
  isAvalonGoodRole,
  isAvalonOccupiedSeat,
  isAvalonPlayerCount,
  isAvalonQuestRound,
  isAvalonVetoLimit,
  isValidAvalonConfig,
  parseAvalonRoleId,
} from './state/types';
export {
  type AvalonView,
  getAvalonActingView,
  parseAvalonView,
  projectAvalonStateForUser,
} from './state/view';
