/** Authoritative plain-text Story Relay engine; delegates persistence and delivery to the platform. */

import {
  type CommandContext,
  type CommonGameLifecycle,
  type CreateGameContext,
  type GameEngineDefinition,
  reject,
  requireHost,
} from '../../platform/engine';
import { guardPhaseExpiry, type PhaseExpiryActorChannel } from '../../platform/room/phaseDeadline';
import { buildRelayChains, buildRelayParticipants } from '../../platform/room/relay/assignment';
import { expireRelayPhase } from '../../platform/room/relay/clock';
import { openRelayStage } from '../../platform/room/relay/stage';
import { decideRelayProgress } from '../../platform/room/relay/tasks';
import { relayDealEffect, relayDealRejection } from '../../platform/room/relay/words';
import { isRoomFull } from '../../platform/room/seating';
import type { StoryRelayCommand } from './commands/types';
import {
  commitStoryRelay,
  STORY_RELAY_REASONS,
  type StoryRelayDecision,
  type StoryRelayEffect,
  type StoryRelayEvent,
} from './domain/decision';
import { evolveStoryRelayState } from './domain/evolve';
import {
  controlStoryRelayGallery,
  createStoryRelayAssignment,
  createStoryRelayRelayKit,
  decideStoryRelayTask,
  STORY_RELAY_EXPIRE_HOOKS,
} from './domain/relay';
import { decideStoryRelayRoom } from './domain/seating';
import { normalizeStoryRelayState } from './state/normalize';
import {
  isValidStoryRelayConfig,
  isValidStoryRelayText,
  STORY_RELAY_GAME_TYPE,
  type StoryRelayConfig,
  type StoryRelayEntry,
  type StoryRelayState,
} from './state/types';

function createInitialState(config: StoryRelayConfig, context: CreateGameContext): StoryRelayState {
  if (!isValidStoryRelayConfig(config)) throw new Error(STORY_RELAY_REASONS.config);
  return normalizeStoryRelayState({
    gameType: STORY_RELAY_GAME_TYPE,
    roomCode: context.roomCode,
    hostUserId: context.hostUserId,
    config: { ...config },
    phase: 'lobby',
    phaseRevision: 0,
    roster: {},
    roundNumber: 0,
    roundId: null,
    promptWords: [],
    dealFailed: false,
    startedAt: null,
    participants: [],
    seatOrder: [],
    stepOffsets: [],
    stepIndex: -1,
    deadlineAt: null,
    readySeats: [],
    skippedSeats: [],
    collecting: false,
    chains: [],
    gallery: null,
    revealSettlementPending: false,
    completedAt: null,
  });
}

function startRound(state: StoryRelayState, context: CommandContext): StoryRelayDecision {
  const hostRejection = requireHost<StoryRelayEvent, StoryRelayEffect>(context, state.hostUserId);
  if (hostRejection !== null) return hostRejection;
  if (!isRoomFull(state.roster, state.config.numberOfPlayers))
    return reject(STORY_RELAY_REASONS.full);
  const roundId = `storyrelay-round:${context.commandId}`;
  const effect = relayDealEffect(state, roundId);
  return effect === null
    ? openRound(state, context, roundId, [])
    : commitStoryRelay([{ type: 'storyrelay.words.requested', roundId }], [effect]);
}

function openRound(
  state: StoryRelayState,
  context: CommandContext,
  roundId: string,
  promptWords: readonly string[],
): StoryRelayDecision {
  const assignment = createStoryRelayAssignment(state.config.numberOfPlayers, context.randomSeed);
  const participants = buildRelayParticipants(
    assignment.seatOrder,
    state.roster,
    (occupant) => occupant.profile.displayName,
  );
  const { deadlineAt, effects } = openRelayStage(state, roundId, 0, context.nowMs);
  return commitStoryRelay(
    [
      {
        type: 'storyrelay.round.started',
        round: {
          roundId,
          promptWords,
          startedAt: context.nowMs,
          ...assignment,
          participants,
          deadlineAt,
          chains: buildRelayChains<StoryRelayEntry>(roundId, assignment.seatOrder),
        },
      },
    ],
    effects,
  );
}

function expirePhase(
  state: StoryRelayState,
  context: CommandContext,
  actorChannel: PhaseExpiryActorChannel = 'system',
): StoryRelayDecision {
  // The revision gate for this command runs in decideStoryRelayCommand
  // (stale revisions reject there); the shared guard sequence covers
  // the actor and deadline gates and the dispatch. System channel
  // only (D3, 2026-11-05 — the public expire command was deleted):
  // no actor gate and no revision gate — staleness is the Worker
  // isCurrent comparison, not a command field.
  // The host retry (`storyrelay.phase.retrySettle`) runs the same
  // guard sequence and the same dispatch, only on the uncontrolled-
  // user channel: decideStoryRelayCommand gates the host first, then
  // calls this with `actorChannel: 'uncontrolledUser'`. It is not an
  // expire send — the retry re-drives the current phase's settle,
  // never a client-sent expiry.
  return guardPhaseExpiry(context, {
    actorChannel,
    deadlineAt: state.deadlineAt,
    notExpiredReason: STORY_RELAY_REASONS.deadline,
    dispatch: (nowMs) =>
      expireRelayPhase(createStoryRelayRelayKit(state), state, nowMs, STORY_RELAY_EXPIRE_HOOKS),
  });
}

/** Decides public commands against the current authoritative round and phase revision. */
export function decideStoryRelayCommand(
  state: StoryRelayState,
  command: StoryRelayCommand,
  context: CommandContext,
): StoryRelayDecision {
  if ('phaseRevision' in command && command.phaseRevision !== state.phaseRevision)
    return reject(STORY_RELAY_REASONS.task);
  switch (command.type) {
    case 'room.seat.take':
    case 'room.seat.leave':
    case 'room.seat.kick':
    case 'room.seat.clear':
    case 'room.seat.fillBots':
    case 'room.profile.update':
    case 'storyrelay.config.update':
      return decideStoryRelayRoom(state, command, context);
    case 'storyrelay.game.begin':
      return state.phase === 'lobby'
        ? startRound(state, context)
        : reject(STORY_RELAY_REASONS.phase);
    case 'storyrelay.words.dealt':
    case 'storyrelay.words.failed': {
      const reason = relayDealRejection(
        state,
        command,
        context,
        isValidStoryRelayText,
        STORY_RELAY_REASONS.phase,
        STORY_RELAY_REASONS.text,
      );
      if (reason !== null) return reject(reason);
      return command.type === 'storyrelay.words.failed'
        ? commitStoryRelay([{ type: 'storyrelay.words.unavailable' }])
        : openRound(state, context, command.roundId, command.words);
    }
    case 'storyrelay.task.ready':
    case 'storyrelay.task.skip':
      return decideRelayProgress(
        createStoryRelayRelayKit(state),
        state,
        command,
        context,
        (authorSeat) => ({
          kind: 'timeout',
          id: context.commandId,
          authorSeat,
          submittedAt: context.nowMs,
        }),
      );
    case 'storyrelay.text.submit':
    case 'storyrelay.task.empty.submit':
      return decideStoryRelayTask(state, command, context);
    case 'storyrelay.phase.settleExpired':
      return expirePhase(state, context);
    default:
      break;
  }
  const hostRejection = requireHost<StoryRelayEvent, StoryRelayEffect>(context, state.hostUserId);
  if (hostRejection !== null) return hostRejection;
  switch (command.type) {
    case 'storyrelay.phase.retrySettle':
      // Host self-rescue (D3 follow-up): re-drives the current phase's
      // settle through the same guard sequence and dispatch as the
      // scheduled delivery, on the uncontrolled-user channel. The host
      // gate already ran above; a host acting through a takeover seat
      // is rejected by requireHost.
      return expirePhase(state, context, 'uncontrolledUser');
    case 'storyrelay.game.restart':
      return state.phase === 'lobby'
        ? reject(STORY_RELAY_REASONS.phase)
        : commitStoryRelay([{ type: 'storyrelay.game.returnedToLobby' }]);
    case 'storyrelay.gallery.pause':
    case 'storyrelay.gallery.resume':
    case 'storyrelay.gallery.advance':
    case 'storyrelay.gallery.rewind':
    case 'storyrelay.gallery.finish':
      return controlStoryRelayGallery(state, command.type, context.nowMs);
  }
}

/** Projects domain phases into the shared room lifecycle. */
export function getStoryRelayLifecycle(state: StoryRelayState): CommonGameLifecycle {
  return state.phase === 'lobby' ? 'setup' : state.phase === 'ended' ? 'ended' : 'ongoing';
}

export const storyRelayEngine = {
  gameType: STORY_RELAY_GAME_TYPE,
  capabilities: {
    nightPhase: false,
    botsAndTakeover: true,
    identityViewing: false,
    revealAnimation: false,
    stageDeadline: true,
    audioOrchestration: false,
    wordLibrary: false,
    gallery: true,
    hostConfig: true,
    botBulkViewing: false,
  },
  createInitialState,
  decide: decideStoryRelayCommand,
  evolve: evolveStoryRelayState,
  normalize: normalizeStoryRelayState,
  getLifecycle: getStoryRelayLifecycle,
} satisfies GameEngineDefinition<
  typeof STORY_RELAY_GAME_TYPE,
  StoryRelayState,
  StoryRelayConfig,
  StoryRelayCommand,
  StoryRelayEvent,
  StoryRelayEffect
>;
