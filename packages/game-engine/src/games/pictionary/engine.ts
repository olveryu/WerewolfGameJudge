/** Concrete authoritative Pictionary engine definition. */

import {
  type CommandContext,
  type CommonGameLifecycle,
  type CreateGameContext,
  type GameEngineDefinition,
  reject,
  requireHost,
  resolveSystemActorEffectId,
} from '../../platform/engine';
import { PICTIONARY_GAME_TYPE, type PictionaryGameType } from '../../platform/protocol/gameTypes';
import { guardPhaseExpiry, type PhaseExpiryActorChannel } from '../../platform/room/phaseDeadline';
import { buildRelayChains, buildRelayParticipants } from '../../platform/room/relay/assignment';
import { relayDeadline } from '../../platform/room/relay/clock';
import { relayDealEffect, relayDealRejection } from '../../platform/room/relay/words';
import { findRosterSeatByUserId } from '../../platform/room/seating';
import type { PictionaryCommand } from './commands/types';
import { commitPictionary, type PictionaryDecision } from './domain/decision';
import type { PictionaryEvent } from './domain/events';
import { evolvePictionaryState } from './domain/evolve';
import {
  REASON_PICTIONARY_PHASE_INVALID,
  REASON_PICTIONARY_PHASE_NOT_EXPIRED,
  REASON_PICTIONARY_ROOM_NOT_FULL,
  REASON_PICTIONARY_TASK_ALREADY_SUBMITTED,
  REASON_PICTIONARY_TASK_INVALID,
  REASON_PICTIONARY_TEXT_INVALID,
  REASON_PICTIONARY_UPLOAD_INVALID,
} from './domain/reasons';
import {
  appendPictionaryExternalEntry,
  controlPictionaryGallery,
  createPictionaryAssignment,
  decidePictionaryTask,
  expirePictionaryPhase,
  getPictionaryAnswerDurationSeconds,
  pictionarySettleDueEffect,
  resolvePictionaryDrawingGate,
} from './domain/relay';
import { decidePictionaryRoom } from './domain/seating';
import { getPictionaryTaskForSeat } from './domain/visibility';
import type { PictionaryEffect } from './effects/types';
import { normalizePictionaryState } from './state/normalize';
import {
  getPictionaryExpectedKind,
  isPictionaryRoomFull,
  isValidPictionaryConfig,
  isValidPictionaryText,
  PICTIONARY_DRAWING_HEIGHT,
  PICTIONARY_DRAWING_MAX_BYTES,
  PICTIONARY_DRAWING_WIDTH,
  type PictionaryConfig,
  type PictionaryDrawingReservation,
  type PictionaryEntry,
  type PictionaryMedia,
  type PictionaryState,
} from './state/types';

function createRound(
  state: PictionaryState,
  context: CommandContext,
  roundId: string,
  promptWords: readonly string[],
): Extract<PictionaryEvent, { readonly type: 'pictionary.round.started' }> {
  const assignment = createPictionaryAssignment(state.config.numberOfPlayers, context.randomSeed);
  return {
    type: 'pictionary.round.started',
    roundId,
    promptWords,
    participants: buildRelayParticipants(
      assignment.seatOrder,
      state.roster,
      (occupant) => occupant.profile.displayName,
    ),
    seatOrder: assignment.seatOrder,
    stepOffsets: assignment.stepOffsets,
    chains: buildRelayChains<PictionaryEntry>(roundId, assignment.seatOrder),
    deadlineAt: relayDeadline(context.nowMs, getPictionaryAnswerDurationSeconds(state, 0)),
  };
}

function decideStartPictionaryRound(
  state: PictionaryState,
  context: CommandContext,
): PictionaryDecision {
  const hostRejection = requireHost<PictionaryEvent, PictionaryEffect>(context, state.hostUserId);
  if (hostRejection !== null) return hostRejection;
  if (state.phase !== 'lobby') {
    return reject(REASON_PICTIONARY_PHASE_INVALID);
  }
  if (!isPictionaryRoomFull(state)) return reject(REASON_PICTIONARY_ROOM_NOT_FULL);
  const roundId = `pictionary-round:${context.commandId}`;
  const effect = relayDealEffect(state, roundId);
  return effect === null
    ? openRound(state, context, roundId, [])
    : commitPictionary([{ type: 'pictionary.words.requested', roundId }], [effect]);
}

function openRound(
  state: PictionaryState,
  context: CommandContext,
  roundId: string,
  words: readonly string[],
): PictionaryDecision {
  const roundEvent = createRound(state, context, roundId, words);
  // Arm the scheduled settle for the answering deadline the round
  // just wrote; the pin is the evolved identity (clearRelayRound
  // advances the revision by one, step 0).
  const settleEffect =
    roundEvent.deadlineAt === null
      ? null
      : pictionarySettleDueEffect({
          roundId: roundEvent.roundId,
          phaseRevision: state.phaseRevision + 1,
          stepIndex: 0,
          deadlineAt: roundEvent.deadlineAt,
        });
  return commitPictionary([roundEvent], settleEffect === null ? [] : [settleEffect]);
}

function decideReservePictionaryDrawing(
  state: PictionaryState,
  context: CommandContext,
): PictionaryDecision {
  const gated = resolvePictionaryDrawingGate(state, context);
  if ('kind' in gated) return gated;
  if (getPictionaryExpectedKind(state.stepIndex) !== 'drawing') {
    return reject(REASON_PICTIONARY_TASK_INVALID);
  }
  if (state.reservations.some((reservation) => reservation.authorSeat === gated.seat)) {
    return reject(REASON_PICTIONARY_TASK_ALREADY_SUBMITTED);
  }
  const reservation: PictionaryDrawingReservation = {
    submissionId: `pictionary-submission:${context.commandId}`,
    entryId: `pictionary-entry:${context.commandId}`,
    chainId: gated.task.chainId,
    authorSeat: gated.seat,
    reservedAt: context.nowMs,
    uploadDeadlineAt: state.deadlineAt,
  };
  return commitPictionary([{ type: 'pictionary.drawing.reserved', reservation }]);
}

function isValidMedia(media: PictionaryMedia): boolean {
  return (
    media.objectKey.length > 0 &&
    media.contentType === 'image/png' &&
    media.width === PICTIONARY_DRAWING_WIDTH &&
    media.height === PICTIONARY_DRAWING_HEIGHT &&
    Number.isSafeInteger(media.byteLength) &&
    media.byteLength > 0 &&
    media.byteLength <= PICTIONARY_DRAWING_MAX_BYTES &&
    media.sha256.length > 0 &&
    (media.replay === null ||
      (media.replay.objectKey.length > 0 &&
        Number.isSafeInteger(media.replay.byteLength) &&
        media.replay.byteLength > 0 &&
        media.replay.byteLength <= 1024 * 1024 &&
        /^[a-f0-9]{64}$/.test(media.replay.sha256) &&
        Number.isSafeInteger(media.replay.durationMs) &&
        media.replay.durationMs >= 2000 &&
        media.replay.durationMs <= 8000))
  );
}

function decideCommitPictionaryDrawing(
  state: PictionaryState,
  submissionId: string,
  media: PictionaryMedia,
  context: CommandContext,
): PictionaryDecision {
  const actor = resolveSystemActorEffectId(context);
  if (actor.kind === 'rejected') return reject(actor.reason);
  if (state.phase !== 'settling') {
    return reject(REASON_PICTIONARY_PHASE_INVALID);
  }
  const reservation = state.reservations.find((item) => item.submissionId === submissionId);
  if (reservation === undefined || !isValidMedia(media)) {
    return reject(REASON_PICTIONARY_UPLOAD_INVALID);
  }
  const entry: PictionaryEntry = {
    kind: 'drawing',
    id: reservation.entryId,
    authorSeat: reservation.authorSeat,
    media,
    submittedAt: context.nowMs,
  };
  // The entry itself is Pictionary's own (an upload callback keyed
  // by submission id); its landing — step resolution, the transition
  // event, and the final step's settlement — is the shared machine's
  // tail, the same one a machine submission lands through.
  return appendPictionaryExternalEntry(
    state,
    { type: 'pictionary.task.submitted', chainId: reservation.chainId, entry, submissionId },
    { chainId: reservation.chainId, entry },
    context.nowMs,
  );
}

function decideExpirePictionaryPhase(
  state: PictionaryState,
  context: CommandContext,
  actorChannel: PhaseExpiryActorChannel = 'system',
): PictionaryDecision {
  // Shared guard sequence, system channel only (D3, 2026-11-05 — the
  // public expire command was deleted): the scheduled settle.due
  // delivery dispatches this as the system actor, with no actor gate
  // and no revision gate (staleness is the Worker's isCurrent check).
  // The host retry (`pictionary.phase.retrySettle`) runs the same
  // guard sequence and the same dispatch, only on the uncontrolled-
  // user channel: the decide case gates the host first, then calls
  // this with `actorChannel: 'uncontrolledUser'`. It is not an expire
  // send — the retry re-drives the current phase's settle, never a
  // client-sent expiry. (The retry is a PhaseCommand, so the decide
  // entry's roundId/phaseRevision gate still rejects a retry bound
  // to a phase that has already advanced.)
  return guardPhaseExpiry(context, {
    actorChannel,
    deadlineAt: state.deadlineAt,
    notExpiredReason: REASON_PICTIONARY_PHASE_NOT_EXPIRED,
    dispatch: (nowMs) => expirePictionaryPhase(state, nowMs),
  });
}

function decidePausePictionaryGallery(
  state: PictionaryState,
  context: CommandContext,
): PictionaryDecision {
  const hostRejection = requireHost<PictionaryEvent, PictionaryEffect>(context, state.hostUserId);
  if (hostRejection !== null) return hostRejection;
  return controlPictionaryGallery(state, 'pictionary.gallery.pause', context.nowMs);
}

function decideResumePictionaryGallery(
  state: PictionaryState,
  context: CommandContext,
): PictionaryDecision {
  const hostRejection = requireHost<PictionaryEvent, PictionaryEffect>(context, state.hostUserId);
  if (hostRejection !== null) return hostRejection;
  return controlPictionaryGallery(state, 'pictionary.gallery.resume', context.nowMs);
}

function decideMovePictionaryGallery(
  state: PictionaryState,
  context: CommandContext,
  direction: 1 | -1,
): PictionaryDecision {
  const hostRejection = requireHost<PictionaryEvent, PictionaryEffect>(context, state.hostUserId);
  if (hostRejection !== null) return hostRejection;
  return controlPictionaryGallery(
    state,
    direction === 1 ? 'pictionary.gallery.advance' : 'pictionary.gallery.rewind',
    context.nowMs,
  );
}

function createInitialPictionaryState(
  config: PictionaryConfig,
  context: CreateGameContext,
): PictionaryState {
  if (!isValidPictionaryConfig(config)) throw new Error('Invalid Pictionary config');
  return normalizePictionaryState({
    gameType: 'pictionary',
    roomCode: context.roomCode,
    hostUserId: context.hostUserId,
    phase: 'lobby',
    phaseRevision: 0,
    config,
    roster: {},
    roundNumber: 0,
    roundId: null,
    promptWords: [],
    dealFailed: false,
    participants: [],
    seatOrder: [],
    stepOffsets: [],
    stepIndex: -1,
    deadlineAt: null,
    readySeats: [],
    reservations: [],
    chains: [],
    gallery: null,
    revealSettlementPending: false,
  });
}

export function getPictionaryLifecycle(state: PictionaryState): CommonGameLifecycle {
  if (state.phase === 'lobby') return 'setup';
  if (state.phase === 'ended') return 'ended';
  return 'ongoing';
}

export function decidePictionaryCommand(
  state: PictionaryState,
  command: PictionaryCommand,
  context: CommandContext,
): PictionaryDecision {
  if (
    'roundId' in command &&
    command.type !== 'pictionary.words.dealt' &&
    command.type !== 'pictionary.words.failed' &&
    command.roundId !== state.roundId
  )
    return reject(REASON_PICTIONARY_TASK_INVALID);
  if ('phaseRevision' in command && command.phaseRevision !== state.phaseRevision) {
    return reject(REASON_PICTIONARY_PHASE_INVALID);
  }
  if ('chainId' in command) {
    const actorSeat =
      context.controlledSeat ??
      (context.actor.kind === 'user'
        ? findRosterSeatByUserId(state.roster, state.config.numberOfPlayers, context.actor.userId)
        : null);
    const task = actorSeat === null ? null : getPictionaryTaskForSeat(state, actorSeat);
    if (
      command.roundId !== state.roundId ||
      command.stepIndex !== state.stepIndex ||
      command.chainId !== task?.chain.id
    )
      return reject(REASON_PICTIONARY_TASK_INVALID);
  }
  switch (command.type) {
    case 'room.seat.take':
    case 'room.seat.leave':
    case 'room.seat.kick':
    case 'room.seat.clear':
    case 'room.seat.fillBots':
    case 'room.profile.update':
    case 'pictionary.config.update':
      return decidePictionaryRoom(state, command, context);
    case 'pictionary.game.begin':
      return decideStartPictionaryRound(state, context);
    case 'pictionary.words.dealt':
    case 'pictionary.words.failed': {
      const reason = relayDealRejection(
        state,
        command,
        context,
        isValidPictionaryText,
        REASON_PICTIONARY_PHASE_INVALID,
        REASON_PICTIONARY_TEXT_INVALID,
      );
      if (reason !== null) return reject(reason);
      return command.type === 'pictionary.words.failed'
        ? commitPictionary([{ type: 'pictionary.words.unavailable' }])
        : openRound(state, context, command.roundId, command.words);
    }
    case 'pictionary.task.ready.set':
    case 'pictionary.task.empty.submit':
    case 'pictionary.text.submit':
      return decidePictionaryTask(state, command, context);
    case 'pictionary.drawing.reserve':
      return decideReservePictionaryDrawing(state, context);
    case 'pictionary.drawing.commit':
      return decideCommitPictionaryDrawing(state, command.submissionId, command.media, context);
    case 'pictionary.phase.settleExpired':
      return decideExpirePictionaryPhase(state, context);
    case 'pictionary.phase.retrySettle': {
      // Host self-rescue (D3 follow-up): re-drives the current phase's
      // settle through the same guard sequence and dispatch as the
      // scheduled delivery, on the uncontrolled-user channel. A host
      // acting through a takeover seat is rejected by requireHost.
      const hostRejection = requireHost<PictionaryEvent, PictionaryEffect>(
        context,
        state.hostUserId,
      );
      if (hostRejection !== null) return hostRejection;
      return decideExpirePictionaryPhase(state, context, 'uncontrolledUser');
    }
    case 'pictionary.gallery.pause':
      return decidePausePictionaryGallery(state, context);
    case 'pictionary.gallery.resume':
      return decideResumePictionaryGallery(state, context);
    case 'pictionary.gallery.advance':
      return decideMovePictionaryGallery(state, context, 1);
    case 'pictionary.gallery.rewind':
      return decideMovePictionaryGallery(state, context, -1);
    case 'pictionary.gallery.finish': {
      const hostRejection = requireHost<PictionaryEvent, PictionaryEffect>(
        context,
        state.hostUserId,
      );
      if (hostRejection !== null) return hostRejection;
      return controlPictionaryGallery(state, command.type, context.nowMs);
    }
    case 'pictionary.game.restart': {
      const hostRejection = requireHost<PictionaryEvent, PictionaryEffect>(
        context,
        state.hostUserId,
      );
      if (hostRejection !== null) return hostRejection;
      return state.phase === 'lobby'
        ? reject(REASON_PICTIONARY_PHASE_INVALID)
        : commitPictionary([{ type: 'pictionary.game.returnedToLobby' }]);
    }
  }
  const exhaustive: never = command;
  return exhaustive;
}

export const pictionaryEngine = {
  gameType: PICTIONARY_GAME_TYPE,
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
  createInitialState: createInitialPictionaryState,
  decide: decidePictionaryCommand,
  evolve: evolvePictionaryState,
  normalize: normalizePictionaryState,
  getLifecycle: getPictionaryLifecycle,
} satisfies GameEngineDefinition<
  PictionaryGameType,
  PictionaryState,
  PictionaryConfig,
  PictionaryCommand,
  PictionaryEvent,
  PictionaryEffect
>;

export type PictionaryEngine = typeof pictionaryEngine;
