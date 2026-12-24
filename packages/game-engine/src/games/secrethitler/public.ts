/** Public pure Secrethitler API for transport, persistence and the client game module. */

export type { AudioEffect } from '../../platform/audio';
export { getBotSeats, isBotOccupant, isBotSeat } from '../../platform/room/seating';
export {
  buildSecrethitlerAssistantContext,
  type SecrethitlerAssistantAsk,
  secrethitlerAssistantAskSchema,
  type SecrethitlerAssistantContext,
  secrethitlerAssistantContextSchema,
  secrethitlerAssistantRequestSchema,
} from './assistant/context';
export { secrethitlerActionId } from './commands/actionId';
export type {
  SecrethitlerCommand,
  SecrethitlerInternalCommand,
  SecrethitlerPublicCommand,
} from './commands/types';
export {
  SECRETHITLER_REASONS,
  type SecrethitlerDecision,
  type SecrethitlerEffect,
  type SecrethitlerEvent,
} from './domain/decision';
export {
  describeSecrethitlerStepConfirmation,
  hasViewedSecrethitlerNightStep,
  SECRETHITLER_NIGHT_VIEW_ACTION_KEY,
} from './domain/nightSteps';
export {
  getSecrethitlerFaction,
  getSecrethitlerNightParticipants,
  getSecrethitlerPolicyPower,
  getSecrethitlerRoleCounts,
} from './domain/rules';
export {
  getSecrethitlerViewModel,
  type SecrethitlerGovernmentView,
  type SecrethitlerHistoryView,
  type SecrethitlerSeatView,
  type SecrethitlerViewModel,
} from './domain/visibility';
export { decideSecrethitlerCommand, getSecrethitlerLifecycle, secrethitlerEngine } from './engine';
export {
  parseSecrethitlerPublicStats,
  type SecrethitlerCompletionPayload,
  secrethitlerCompletionPayloadSchema,
  type SecrethitlerPublicStats,
} from './publicStats';
export { SECRETHITLER_STATE_CODEC, SECRETHITLER_VIEW_CODEC } from './state/codec';
export { parseSecrethitlerState } from './state/parseState';
export { parseSecrethitlerView } from './state/parseView';
export {
  DEFAULT_SECRETHITLER_CONFIG,
  getSecrethitlerOccupiedSeatCount,
  getSecrethitlerUserSeat,
  getSecrethitlerViewingParticipants,
  isSecrethitlerOccupiedSeat,
  isValidSecrethitlerConfig,
  SECRETHITLER_CHANCELLOR_HAND_SIZE,
  SECRETHITLER_CONFIG_SCHEMA,
  SECRETHITLER_DEFAULT_PLAYERS,
  SECRETHITLER_DEFAULT_VOTE_MODE,
  SECRETHITLER_ELECTION_FAILURE_LIMIT,
  SECRETHITLER_FASCIST_POLICIES_TO_WIN,
  SECRETHITLER_GAME_TYPE,
  SECRETHITLER_HITLER_ELECTION_FASCIST_POLICIES,
  SECRETHITLER_HITLER_KNOWS_MAX_PLAYERS,
  SECRETHITLER_LEGISLATIVE_HAND_SIZE,
  SECRETHITLER_LIBERAL_POLICIES_TO_WIN,
  SECRETHITLER_MAX_PLAYERS,
  SECRETHITLER_MIN_PLAYERS,
  SECRETHITLER_NIGHT_STEP_IDS,
  SECRETHITLER_PHASES,
  SECRETHITLER_POLICY_PEEK_COUNT,
  SECRETHITLER_ROLES,
  SECRETHITLER_VETO_FASCIST_POLICIES,
  SECRETHITLER_VOTE_MODES,
  type SecrethitlerConfig,
  type SecrethitlerEndReason,
  type SecrethitlerFaction,
  type SecrethitlerHumanSeat,
  type SecrethitlerNightStep,
  type SecrethitlerPhase,
  type SecrethitlerPhaseKind,
  type SecrethitlerPolicy,
  type SecrethitlerPower,
  type SecrethitlerRole,
  type SecrethitlerState,
  type SecrethitlerVote,
  type SecrethitlerVoteMode,
  type SecrethitlerWinner,
} from './state/types';
export {
  projectSecrethitlerStateForUser,
  type SecrethitlerView,
  selectSecrethitlerViewModel,
} from './state/view';
