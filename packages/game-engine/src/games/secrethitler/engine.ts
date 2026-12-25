/** Authoritative Secrethitler engine; delegates persistence and delivery to the platform. */

import {
  acknowledgeAudioQueue,
  guardNarrationHold,
  type NarrationHoldPolicy,
} from '../../platform/audio';
import {
  type CommandContext,
  type CommonGameLifecycle,
  type CreateGameContext,
  type GameEngineDefinition,
  reject,
  requireHost,
} from '../../platform/engine';
import { resolveActingSeat } from '../../platform/room/actingSeat';
import {
  decideConfirmViewed,
  decideMarkBotsViewed,
  haveAllViewed,
} from '../../platform/room/identityViewing';
import { isBotSeat, isRoomFull } from '../../platform/room/seating';
import type { StepSubmission } from '../../platform/steps';
import {
  decideBotAcknowledgements,
  decideStepSubmission,
  REASON_STEP_STALE,
} from '../../platform/steps';
import { secrethitlerActionId } from './commands/actionId';
import type { SecrethitlerCommand } from './commands/types';
import {
  commitSecrethitler,
  SECRETHITLER_REASONS,
  type SecrethitlerDecision,
  type SecrethitlerEffect,
  type SecrethitlerEvent,
} from './domain/decision';
import { evolveSecrethitlerState } from './domain/evolve';
import { beginSecrethitlerNight, decideSecrethitlerGameplay } from './domain/gameplay';
import { evaluateSecrethitlerNightProgress } from './domain/nightProgression';
import { createSecrethitlerNightRuntime } from './domain/nightSteps';
import {
  chooseSecrethitlerFirstPresident,
  createSecrethitlerPolicyDeck,
  dealSecrethitlerIdentities,
  getSecrethitlerNightParticipants,
} from './domain/rules';
import { decideSecrethitlerRoom } from './domain/seating';
import { normalizeSecrethitlerState } from './state/normalize';
import {
  getSecrethitlerViewingParticipants,
  isValidSecrethitlerConfig,
  SECRETHITLER_GAME_TYPE,
  type SecrethitlerConfig,
  type SecrethitlerState,
} from './state/types';

function createInitialState(
  config: SecrethitlerConfig,
  context: CreateGameContext,
): SecrethitlerState {
  if (!isValidSecrethitlerConfig(config)) throw new Error(SECRETHITLER_REASONS.config);
  return normalizeSecrethitlerState({
    gameType: SECRETHITLER_GAME_TYPE,
    roomCode: context.roomCode,
    hostUserId: context.hostUserId,
    phase: { kind: 'lobby' },
    phaseRevision: 0,
    config: { ...config },
    roster: {},
    identities: {},
    roleViewedSeats: [],
    gameSequence: 0,
    xpSettled: false,
    pendingAudioEffects: [],
    isAudioPlaying: false,
    audioBatchId: 0,
    livingSeats: [],
    nextPresidentSeat: 0,
    electionTracker: 0,
    lastPresidentSeat: null,
    lastChancellorSeat: null,
    liberalPolicies: 0,
    fascistPolicies: 0,
    policyDeck: [],
    policyDiscard: [],
    investigatedSeats: [],
    lastInvestigation: null,
    history: { governments: [], policies: [], actions: [] },
    lastPublicResult: null,
  });
}

/** 对局结束时发结算 effect，Worker 据此发 XP 奖励；xpSettled 保证恰好一次。 */
/**
 * Host deals the game: assign identities and
 * enter the viewing stage. Dealing never starts play — the host
 * begins the game only once every seat has viewed its identity.
 */
function startGame(state: SecrethitlerState, context: CommandContext): SecrethitlerDecision {
  const hostRejection = requireHost<SecrethitlerEvent, SecrethitlerEffect>(
    context,
    state.hostUserId,
    SECRETHITLER_REASONS.notHostStart,
  );
  if (hostRejection !== null) return hostRejection;
  if (state.phase.kind !== 'lobby') return reject(SECRETHITLER_REASONS.phase);
  if (!isRoomFull(state.roster, state.config.numberOfPlayers))
    return reject(SECRETHITLER_REASONS.full);
  return commitSecrethitler([
    {
      type: 'secrethitler.game.started',
      identities: dealSecrethitlerIdentities(state, context.randomSeed),
      gameSequence: state.gameSequence + 1,
      firstPresidentSeat: chooseSecrethitlerFirstPresident(state, context.randomSeed),
      policyDeck: createSecrethitlerPolicyDeck(context.randomSeed),
    },
  ]);
}

/** Host begins play from the viewing stage: the identity checkpoint must be complete. */
function beginGame(state: SecrethitlerState, context: CommandContext): SecrethitlerDecision {
  const hostRejection = requireHost<SecrethitlerEvent, SecrethitlerEffect>(
    context,
    state.hostUserId,
    SECRETHITLER_REASONS.notHostBegin,
  );
  if (hostRejection !== null) return hostRejection;
  if (state.phase.kind !== 'viewing') return reject(SECRETHITLER_REASONS.phase);
  if (!haveAllViewed(getSecrethitlerViewingParticipants(state), state.roleViewedSeats))
    return reject(SECRETHITLER_REASONS.notAllViewed);
  return beginSecrethitlerNight(state);
}

/**
 * Identity Viewing Protocol: records that the actor's seat viewed its
 * identity. Idempotent, and accepted in any in-game phase; the record
 * only gates the host's begin command in the viewing stage.
 */
function markRoleViewed(
  state: SecrethitlerState,
  gameSequence: number,
  context: CommandContext,
): SecrethitlerDecision {
  return decideConfirmViewed({
    actingSeat: resolveActingSeat(state, state.config.numberOfPlayers, context),
    viewedSeats: state.roleViewedSeats,
    // A confirmation from an earlier deal never records the current one.
    phaseRejection:
      state.phase.kind === 'lobby' ||
      state.phase.kind === 'ended' ||
      state.gameSequence !== gameSequence
        ? reject(SECRETHITLER_REASONS.phase)
        : null,
    buildViewedEvent: (seat) => ({ type: 'secrethitler.role.viewed', seat }),
    commit: commitSecrethitler,
  });
}

function restartGame(
  state: SecrethitlerState,
  command: Extract<SecrethitlerCommand, { readonly type: 'secrethitler.game.restart' }>,
  context: CommandContext,
): SecrethitlerDecision {
  const hostRejection = requireHost<SecrethitlerEvent, SecrethitlerEffect>(
    context,
    state.hostUserId,
    SECRETHITLER_REASONS.notHostAbort,
  );
  if (hostRejection !== null) return hostRejection;
  if (
    state.phase.kind === 'lobby' ||
    state.gameSequence !== command.gameSequence ||
    (state.phase.kind === 'ended') !== command.wasEnded
  )
    return reject(SECRETHITLER_REASONS.phase);
  return commitSecrethitler([{ type: 'secrethitler.game.returnedToLobby' }]);
}

function markAllBotsViewed(
  state: SecrethitlerState,
  context: CommandContext,
): SecrethitlerDecision {
  return decideMarkBotsViewed({
    gateRejection:
      state.phase.kind === 'lobby' || state.phase.kind === 'ended'
        ? reject(SECRETHITLER_REASONS.phase)
        : requireHost<SecrethitlerEvent, SecrethitlerEffect>(
            context,
            state.hostUserId,
            SECRETHITLER_REASONS.notHostMarkBots,
          ),
    participants: getSecrethitlerViewingParticipants(state),
    viewedSeats: state.roleViewedSeats,
    noBotSeatsReason: SECRETHITLER_REASONS.noBotSeats,
    buildViewedEvent: (seat) => ({ type: 'secrethitler.role.viewed', seat }),
    commit: commitSecrethitler,
  });
}

function markAllBotsGroupConfirmed(
  state: SecrethitlerState,
  context: CommandContext,
): SecrethitlerDecision {
  const hostRejection = requireHost<SecrethitlerEvent, SecrethitlerEffect>(
    context,
    state.hostUserId,
    SECRETHITLER_REASONS.notHostMarkBots,
  );
  if (hostRejection !== null) return hostRejection;
  const phase = state.phase;
  if (phase.kind !== 'night') return reject(SECRETHITLER_REASONS.phase);
  const currentStep = phase.steps.current;
  const bots =
    currentStep === null
      ? []
      : getSecrethitlerNightParticipants(state).filter((seat) => isBotSeat(state.roster, seat));
  const decision = decideBotAcknowledgements(
    createSecrethitlerNightRuntime(),
    state,
    bots,
    SECRETHITLER_REASONS.noBotSeats,
  );
  if (decision.kind === 'reject') return reject(decision.reason);
  return commitSecrethitler(
    decision.events.map((event) => ({ type: 'secrethitler.night.step', event })),
  );
}

/** Records an authorized first-night view through the shared step mechanism. */
function submitNightStep(
  state: SecrethitlerState,
  gameSequence: number,
  submission: StepSubmission,
  context: CommandContext,
): SecrethitlerDecision {
  if (state.phase.kind !== 'night' || state.gameSequence !== gameSequence)
    return reject(REASON_STEP_STALE);
  const resolved = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (resolved.kind === 'rejected') return reject(resolved.reason);
  const decision = decideStepSubmission(
    createSecrethitlerNightRuntime(),
    state,
    resolved.value,
    submission,
  );
  if (decision.kind === 'reject') return reject(decision.reason);
  return commitSecrethitler(
    decision.events.map((event) => ({ type: 'secrethitler.night.step', event })),
  );
}

/** 房主播完指定批次后提交 ack：当前批次清空队列、释放音频门；旧批次幂等空转；未入队的批次拒绝。 */
function ackAudio(
  state: SecrethitlerState,
  audioBatchId: number,
  context: CommandContext,
): SecrethitlerDecision {
  const hostRejection = requireHost<SecrethitlerEvent, SecrethitlerEffect>(
    context,
    state.hostUserId,
    SECRETHITLER_REASONS.notHostAckAudio,
  );
  if (hostRejection !== null) return hostRejection;
  const ack = acknowledgeAudioQueue(state, audioBatchId);
  switch (ack.kind) {
    case 'alreadyAcknowledged':
      return commitSecrethitler([]);
    case 'unknownBatch':
      return reject(SECRETHITLER_REASONS.unknownAudioBatch);
    case 'cleared':
      return commitSecrethitler([{ type: 'secrethitler.audio.cleared', audioBatchId }]);
  }
}

function decideCommand(
  state: SecrethitlerState,
  command: SecrethitlerCommand,
  context: CommandContext,
): SecrethitlerDecision {
  if ('actionId' in command && command.actionId !== secrethitlerActionId(state))
    return reject(SECRETHITLER_REASONS.phase);
  switch (command.type) {
    case 'room.seat.take':
    case 'room.seat.leave':
    case 'room.seat.kick':
    case 'room.seat.clear':
    case 'room.seat.fillBots':
    case 'room.profile.update':
    case 'secrethitler.config.update':
      return decideSecrethitlerRoom(state, command, context);
    case 'secrethitler.roles.assign':
      if (command.gameSequence !== state.gameSequence) return reject(SECRETHITLER_REASONS.phase);
      return startGame(state, context);
    case 'secrethitler.game.begin':
      if (command.gameSequence !== state.gameSequence) return reject(SECRETHITLER_REASONS.phase);
      return beginGame(state, context);
    case 'secrethitler.game.restart':
      return restartGame(state, command, context);
    case 'secrethitler.bots.markAllBotsViewed':
      if (command.gameSequence !== state.gameSequence) return reject(SECRETHITLER_REASONS.phase);
      return markAllBotsViewed(state, context);
    case 'secrethitler.bots.markAllBotsGroupConfirmed':
      return markAllBotsGroupConfirmed(state, context);
    case 'secrethitler.role.viewed':
      return markRoleViewed(state, command.gameSequence, context);
    case 'secrethitler.audio.ack':
      return ackAudio(state, command.audioBatchId, context);
    case 'secrethitler.step.submit':
      return submitNightStep(state, command.gameSequence, command.submission, context);
  }
  return decideSecrethitlerGameplay(state, command, context) ?? reject(SECRETHITLER_REASONS.phase);
}

/**
 * Narration hold: while narration plays (the first night and the
 * night-end batch that carries into the first election), every table
 * action waits. Exempt: the host's ack that ends the batch, a seated
 * player's account data, and the settle clock, whose own guards decide.
 */
const SECRETHITLER_NARRATION_HOLD: NarrationHoldPolicy<SecrethitlerCommand['type']> = {
  'room.seat.take': 'held',
  'room.seat.leave': 'held',
  'room.seat.kick': 'held',
  'room.seat.clear': 'held',
  'room.seat.fillBots': 'held',
  'room.profile.update': 'exempt',
  'secrethitler.config.update': 'held',
  'secrethitler.roles.assign': 'held',
  'secrethitler.game.begin': 'held',
  'secrethitler.phase.retrySettle': 'exempt',
  'secrethitler.phase.settleExpired': 'exempt',
  'secrethitler.game.restart': 'held',
  'secrethitler.bots.markAllBotsViewed': 'held',
  'secrethitler.bots.markAllBotsGroupConfirmed': 'held',
  'secrethitler.audio.ack': 'exempt',
  'secrethitler.role.viewed': 'held',
  'secrethitler.step.submit': 'held',
  'secrethitler.government.preselect': 'held',
  'secrethitler.government.nominate': 'held',
  'secrethitler.government.castVote': 'held',
  'secrethitler.policy.presidentDiscard': 'held',
  'secrethitler.policy.chancellorResolve': 'held',
  'secrethitler.policy.vetoRespond': 'held',
  'secrethitler.action.investigate': 'held',
  'secrethitler.action.acknowledgeInvestigation': 'held',
  'secrethitler.action.specialElection': 'held',
  'secrethitler.action.execute': 'held',
  'secrethitler.action.acknowledgePolicyPeek': 'held',
};

/**
 * Decides public and worker-internal commands against the authoritative state.
 * Held commands wait for narration first (`SECRETHITLER_NARRATION_HOLD`).
 */
export function decideSecrethitlerCommand(
  state: SecrethitlerState,
  command: SecrethitlerCommand,
  context: CommandContext,
): SecrethitlerDecision {
  const heldReason = guardNarrationHold(
    state,
    command.type,
    SECRETHITLER_NARRATION_HOLD,
    SECRETHITLER_REASONS.audioPlaying,
  );
  if (heldReason !== null) return reject(heldReason);
  const decision = decideCommand(state, command, context);
  if (
    decision.kind !== 'commit' ||
    (command.type !== 'secrethitler.audio.ack' &&
      command.type !== 'secrethitler.step.submit' &&
      command.type !== 'secrethitler.bots.markAllBotsGroupConfirmed')
  )
    return decision;
  const intermediate = decision.events.reduce(evolveSecrethitlerState, state);
  const progression = evaluateSecrethitlerNightProgress(intermediate, context.nowMs);
  return progression.length === 0
    ? decision
    : commitSecrethitler([...decision.events, ...progression], decision.effects);
}

/** Projects domain phases into the shared room lifecycle. */
export function getSecrethitlerLifecycle(state: SecrethitlerState): CommonGameLifecycle {
  return state.phase.kind === 'lobby'
    ? 'setup'
    : state.phase.kind === 'ended'
      ? 'ended'
      : 'ongoing';
}

export const secrethitlerEngine = {
  gameType: SECRETHITLER_GAME_TYPE,
  capabilities: {
    nightPhase: false,
    botsAndTakeover: true,
    identityViewing: true,
    revealAnimation: true,
    stageDeadline: true,
    audioOrchestration: true,
    wordLibrary: false,
    gallery: false,
    hostConfig: true,
    botBulkViewing: true,
  },
  createInitialState,
  decide: decideSecrethitlerCommand,
  evolve: evolveSecrethitlerState,
  normalize: normalizeSecrethitlerState,
  getLifecycle: getSecrethitlerLifecycle,
} satisfies GameEngineDefinition<
  typeof SECRETHITLER_GAME_TYPE,
  SecrethitlerState,
  SecrethitlerConfig,
  SecrethitlerCommand,
  SecrethitlerEvent,
  SecrethitlerEffect
>;
