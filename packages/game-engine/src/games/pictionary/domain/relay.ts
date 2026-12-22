/**
 * Pictionary assembly over the shared relay chain machine.
 *
 * The machine (platform/room/relay) owns the flow logic; this module
 * binds it to Pictionary: its reason strings, its text rule (1..512
 * chars, stored verbatim, blank text allowed), its entry shapes
 * (text and missed here; drawings arrive through the reservation /
 * commit path Pictionary keeps its own), its previous-entry
 * projection (the full entry — Pictionary's task projection is the
 * privacy boundary and shows exactly the one previous entry), its
 * reservation gate (a reserved drawing already claims the seat's
 * submission). Settlement is emitted when the gallery begins, from
 * the frozen participants who authored a drawing or non-blank text.
 *
 * Pictionary persists its gallery position two-dimensionally
 * ({chainIndex, entryIndex}); the machine speaks a linear position.
 * The slice adapter converts on the way in and the phase-event
 * factory converts back on the way out, so the persisted shape remains
 * independent from the machine's linear position.
 */

import {
  buildGameCompletionPayloadV2,
  type CommandContext,
  reject,
} from '../../../platform/engine';
import { PICTIONARY_GAME_TYPE } from '../../../platform/protocol/gameTypes';
import { buildSettleDueEffect } from '../../../platform/room/phaseDeadline';
import { createRelayAssignment } from '../../../platform/room/relay/assignment';
import {
  expireRelayPhase,
  relayDeadline,
  type RelayExpireHooks,
} from '../../../platform/room/relay/clock';
import {
  controlRelayGallery,
  relayRevealDuration,
  relayTextRevealDuration,
} from '../../../platform/room/relay/gallery';
import {
  appendRelayEntryTail,
  decideRelayTask,
  type RelayTaskHooks,
  resolveRelayTaskGate,
} from '../../../platform/room/relay/tasks';
import type {
  RelayEventKit,
  RelayGalleryControl,
  RelayGalleryState,
  RelaySettleIdentity,
  RelayTask,
  RelayTaskCommand,
} from '../../../platform/room/relay/types';
import { relayPromptChoices } from '../../../platform/room/relay/words';
import type { PictionaryCommand } from '../commands/types';
import type { PictionaryEffect } from '../effects/types';
import type { PictionaryCompletionPayload } from '../publicStats';
import {
  getPictionaryExpectedKind,
  isPictionaryFinalStep,
  isValidPictionaryText,
  PICTIONARY_MAX_PLAYERS,
  PICTIONARY_MIN_PLAYERS,
  type PictionaryEntry,
  type PictionaryGalleryState,
  type PictionaryState,
} from '../state/types';
import { commitPictionary, type PictionaryDecision } from './decision';
import type { PictionaryEvent } from './events';
import {
  REASON_PICTIONARY_GALLERY_MANUAL,
  REASON_PICTIONARY_PHASE_EXPIRED,
  REASON_PICTIONARY_PHASE_INVALID,
  REASON_PICTIONARY_TASK_ALREADY_SUBMITTED,
  REASON_PICTIONARY_TASK_INVALID,
  REASON_PICTIONARY_TEXT_INVALID,
} from './reasons';

/** The shared machine's view of Pictionary state: every field as-is, gallery linearized. */
export type PictionaryRelaySlice = Omit<PictionaryState, 'gallery'> & {
  readonly gallery: RelayGalleryState | null;
};

function toLinearGallery(state: PictionaryState): RelayGalleryState | null {
  const gallery = state.gallery;
  if (gallery === null) return null;
  const entryCount = state.stepIndex + 1;
  return {
    position: gallery.chainIndex * entryCount + gallery.entryIndex,
    revealedPosition: gallery.revealedPosition,
    isPlaying: gallery.isPlaying,
    remainingMs: gallery.remainingMs,
    revealStartedAt: gallery.revealStartedAt,
    revealDurationMs: gallery.revealDurationMs,
  };
}

function fromLinearGallery(gallery: RelayGalleryState, stepIndex: number): PictionaryGalleryState {
  const entryCount = stepIndex + 1;
  return {
    chainIndex: Math.floor(gallery.position / entryCount),
    entryIndex: gallery.position % entryCount,
    isPlaying: gallery.isPlaying,
    revealedPosition: gallery.revealedPosition,
    remainingMs: gallery.remainingMs,
    revealStartedAt: gallery.revealStartedAt,
    revealDurationMs: gallery.revealDurationMs,
  };
}

/** Adapts authoritative state for the shared machine without touching the persisted shape. */
export function toPictionaryRelaySlice(state: PictionaryState): PictionaryRelaySlice {
  return { ...state, gallery: toLinearGallery(state) };
}

/** Builds a phase event; the machine's linear gallery is stored back two-dimensionally. */
function pictionaryPhase(
  phase: PictionaryState['phase'],
  deadlineAt: number | null,
  stepIndex: number,
  gallery: RelayGalleryState | null,
): PictionaryEvent {
  return {
    type: 'pictionary.phase.changed',
    phase,
    stepIndex,
    deadlineAt,
    gallery: gallery === null ? null : fromLinearGallery(gallery, stepIndex),
  };
}

/** Builds the scheduled settle effect for one armed stage deadline; the pin is the evolved phase identity. */
export function pictionarySettleDueEffect(identity: RelaySettleIdentity): PictionaryEffect {
  return buildSettleDueEffect(PICTIONARY_GAME_TYPE, identity);
}
/** Binds the shared machine to Pictionary's reasons, shape, events and effects. */
function createPictionaryRelayKit(
  state: PictionaryState,
): RelayEventKit<PictionaryEntry, PictionaryEvent, PictionaryEffect, PictionaryCompletionPayload> {
  return {
    reasons: {
      phase: REASON_PICTIONARY_PHASE_INVALID,
      task: REASON_PICTIONARY_TASK_INVALID,
      taskExpired: REASON_PICTIONARY_PHASE_EXPIRED,
      submitted: REASON_PICTIONARY_TASK_ALREADY_SUBMITTED,
      text: REASON_PICTIONARY_TEXT_INVALID,
      manual: REASON_PICTIONARY_GALLERY_MANUAL,
    },
    shape: {
      numberOfPlayers: state.config.numberOfPlayers,
      transitionDurationSeconds: state.config.transitionDurationSeconds,
      galleryItemDurationSeconds: state.config.galleryItemDurationSeconds,
    },
    revealDuration: (entry) =>
      entry.kind === 'text'
        ? relayTextRevealDuration(entry.text)
        : entry.kind === 'drawing'
          ? (entry.media.replay?.durationMs ?? 0)
          : 0,
    commit: (events, effects = []) => commitPictionary(events, effects),
    phaseChanged: (phase, deadlineAt, stepIndex, gallery) =>
      pictionaryPhase(phase, deadlineAt, stepIndex, gallery),
    taskReady: (seat, isReady) => ({ type: 'pictionary.task.readiness.changed', seat, isReady }),
    entryAppended: (chainId, entry) => ({
      type: 'pictionary.task.submitted',
      chainId,
      entry,
      submissionId: null,
    }),
    roundCompleted: () => {
      // Pictionary derives completion from the step index.
      throw new Error('Pictionary has no round-completed event');
    },
    completionEffect: (payload) => ({ type: 'pictionary.game.completed', payload }),
    settleDueEffect: (identity) => pictionarySettleDueEffect(identity),
  };
}

/**
 * Assembles Pictionary's one settlement payload for a completed
 * round: the frozen participant list supplies the humans (bot seats
 * carry no user id and drop out), narrowed to seats that authored a
 * drawing or a non-blank text across the round's chains.
 */
function buildPictionaryCompletionPayload(
  state: Pick<PictionaryState, 'roundId' | 'chains' | 'participants'>,
  nowMs: number,
): PictionaryCompletionPayload | null {
  if (state.roundId === null) throw new Error('[FAIL-FAST] Completion requires a round');
  const entries = state.chains.flatMap((chain) => chain.entries);
  const countsBySeat = new Map<number, { textSubmissions: number; drawingSubmissions: number }>();
  for (const entry of entries) {
    if (entry.kind !== 'drawing' && !(entry.kind === 'text' && entry.text.trim().length > 0)) {
      continue;
    }
    const counts = countsBySeat.get(entry.authorSeat) ?? {
      textSubmissions: 0,
      drawingSubmissions: 0,
    };
    if (entry.kind === 'drawing') counts.drawingSubmissions += 1;
    else counts.textSubmissions += 1;
    countsBySeat.set(entry.authorSeat, counts);
  }
  const humans = state.participants
    .toSorted((left, right) => left.seat - right.seat)
    .flatMap((participant) =>
      participant.userId !== null ? [{ seat: participant.seat, userId: participant.userId }] : [],
    );
  const stats = humans.map(({ userId, seat }) => ({
    userId,
    gamesPlayed: 1 as const,
    ...(countsBySeat.get(seat) ?? { textSubmissions: 0, drawingSubmissions: 0 }),
  }));
  return buildGameCompletionPayloadV2({
    roundId: state.roundId,
    completedAt: nowMs,
    humans,
    minimumHumanPlayers: PICTIONARY_MIN_PLAYERS,
    playerCount: state.participants.length,
    includeSeat: (player) => countsBySeat.has(player.seat),
    stats,
  });
}

/** Creates the persisted player permutation and Williams relay offsets for one round. */
export function createPictionaryAssignment(numberOfPlayers: number, randomSeed: string) {
  return createRelayAssignment(numberOfPlayers, randomSeed, {
    seedSuffix: ':pictionary-relay',
    minPlayers: PICTIONARY_MIN_PLAYERS,
    maxPlayers: PICTIONARY_MAX_PLAYERS,
    rangeError: `Pictionary requires ${PICTIONARY_MIN_PLAYERS} to ${PICTIONARY_MAX_PLAYERS} players`,
  });
}

/**
 * Seconds a step's answering phase lasts: drawing steps use the
 * drawing duration, text steps the guess duration.
 */
export function getPictionaryAnswerDurationSeconds(
  state: Pick<PictionaryState, 'config'>,
  stepIndex: number,
): number | null {
  return getPictionaryExpectedKind(stepIndex) === 'drawing'
    ? state.config.drawingDurationSeconds
    : state.config.guessDurationSeconds;
}

function createPictionaryTaskHooks(
  state: PictionaryState,
): RelayTaskHooks<
  PictionaryEntry,
  PictionaryEntry,
  PictionaryEvent,
  PictionaryEffect,
  PictionaryCompletionPayload
> {
  return {
    stripPreviousEntry: (entry) => entry,
    validateText: (text, seat) => {
      const choices = relayPromptChoices(state, seat, state.stepIndex);
      return isValidPictionaryText(text) && (choices.length === 0 || choices.includes(text));
    },
    expectedKind: (stepIndex) => getPictionaryExpectedKind(stepIndex),
    submissionRejection: (seat) =>
      state.reservations.some((reservation) => reservation.authorSeat === seat)
        ? REASON_PICTIONARY_TASK_ALREADY_SUBMITTED
        : null,
    buildEntry: (submission, seat, context, task) =>
      submission.kind === 'text'
        ? {
            kind: 'text',
            id: `pictionary-entry:${context.commandId}`,
            authorSeat: seat,
            text: submission.text,
            submittedAt: context.nowMs,
          }
        : {
            kind: 'missed',
            id: `pictionary-missed:${context.commandId}:${task.chainId}`,
            authorSeat: seat,
            expectedKind: getPictionaryExpectedKind(task.stepIndex),
          },
    onRoundCompleted: () => ({ events: [], effects: [] }),
  };
}

type TaskCommand = Extract<
  PictionaryCommand,
  {
    readonly type:
      'pictionary.task.ready.set' | 'pictionary.text.submit' | 'pictionary.task.empty.submit';
  }
>;

/** Decides authenticated readiness or a final submission through the shared machine. */
export function decidePictionaryTask(
  state: PictionaryState,
  command: TaskCommand,
  context: CommandContext,
): PictionaryDecision {
  const identity = {
    roundId: command.roundId,
    stepIndex: command.stepIndex,
    chainId: command.chainId,
  };
  const relayCommand: RelayTaskCommand =
    command.type === 'pictionary.task.ready.set'
      ? { ...identity, kind: 'ready', isReady: command.isReady }
      : command.type === 'pictionary.text.submit'
        ? { ...identity, kind: 'text', text: command.text }
        : { ...identity, kind: 'empty' };
  return decideRelayTask(
    createPictionaryRelayKit(state),
    toPictionaryRelaySlice(state),
    relayCommand,
    context,
    createPictionaryTaskHooks(state),
  );
}

/**
 * Runs the shared machine's gate order (phase, deadline, acting
 * seat, task, duplicate) for the drawing reservation, which carries
 * no task identity of its own — the decide entry has already bound
 * the command's identity to the actor's task. The reservation's own
 * gates (the step expects a drawing, no reservation already claims
 * the seat) stay with the caller.
 */
export function resolvePictionaryDrawingGate(
  state: PictionaryState,
  context: CommandContext,
): { readonly seat: number; readonly task: RelayTask<PictionaryEntry> } | PictionaryDecision {
  return resolveRelayTaskGate(
    createPictionaryRelayKit(state),
    toPictionaryRelaySlice(state),
    'settling',
    null,
    context,
    (entry) => entry,
  );
}

/**
 * Lands an entry built outside the task machine (a drawing commit:
 * an upload callback keyed by submission id) through the shared
 * step tail — step resolution, the transition event, and the final
 * step's transition fire exactly as a machine submission's do. The
 * caller supplies its own submitted event, which carries the
 * submission id the machine's factory would write as null.
 */
export function appendPictionaryExternalEntry(
  state: PictionaryState,
  submittedEvent: PictionaryEvent,
  appended: { readonly chainId: string; readonly entry: PictionaryEntry },
  nowMs: number,
): PictionaryDecision {
  return appendRelayEntryTail(
    createPictionaryRelayKit(state),
    toPictionaryRelaySlice(state),
    submittedEvent,
    appended,
    nowMs,
    createPictionaryTaskHooks(state),
  );
}

const PICTIONARY_GALLERY_CONTROLS: Readonly<Record<string, RelayGalleryControl>> = {
  'pictionary.gallery.pause': 'pause',
  'pictionary.gallery.resume': 'resume',
  'pictionary.gallery.advance': 'advance',
  'pictionary.gallery.rewind': 'rewind',
  'pictionary.gallery.finish': 'finish',
};

/** Applies host playback controls after the caller has checked host and revision. */
export function controlPictionaryGallery(
  state: PictionaryState,
  type: string,
  nowMs: number,
): PictionaryDecision {
  const control = PICTIONARY_GALLERY_CONTROLS[type];
  if (control === undefined) return reject(REASON_PICTIONARY_PHASE_INVALID);
  return controlRelayGallery(
    createPictionaryRelayKit(state),
    toPictionaryRelaySlice(state),
    control,
    nowMs,
  );
}

/**
 * Pictionary transition continuation: the last step's expiry enters
 * the gallery and settles rewards; earlier steps open the next answering step.
 */
const PICTIONARY_EXPIRE_HOOKS: RelayExpireHooks<
  PictionaryEntry,
  PictionaryEvent,
  PictionaryEffect,
  PictionaryRelaySlice
> = {
  resolveTransition: (kit, state, nowMs) => {
    const nextStepIndex = state.stepIndex + 1;
    if (state.roundId === null) throw new Error('[FAIL-FAST] Transition requires a round');
    if (!isPictionaryFinalStep(state)) {
      const deadlineAt = relayDeadline(
        nowMs,
        getPictionaryAnswerDurationSeconds(state, nextStepIndex),
      );
      const settleEffect =
        kit.settleDueEffect === undefined || deadlineAt === null
          ? null
          : kit.settleDueEffect({
              roundId: state.roundId,
              phaseRevision: state.phaseRevision + 1,
              stepIndex: nextStepIndex,
              deadlineAt,
            });
      return kit.commit(
        [kit.phaseChanged('answering', deadlineAt, nextStepIndex, null)],
        settleEffect === null ? [] : [settleEffect],
      );
    }
    const isPlaying = state.config.galleryItemDurationSeconds !== null;
    const revealDurationMs = relayRevealDuration(kit, state, 0);
    const deadlineAt = relayDeadline(
      nowMs + revealDurationMs,
      state.config.galleryItemDurationSeconds,
    );
    const settleEffect =
      kit.settleDueEffect === undefined || deadlineAt === null
        ? null
        : kit.settleDueEffect({
            roundId: state.roundId,
            phaseRevision: state.phaseRevision + 1,
            stepIndex: state.stepIndex,
            deadlineAt,
          });
    const completionPayload = state.revealSettlementPending
      ? buildPictionaryCompletionPayload(state, nowMs)
      : null;
    return kit.commit(
      [
        kit.phaseChanged('gallery', deadlineAt, state.stepIndex, {
          position: 0,
          revealedPosition: 0,
          isPlaying,
          remainingMs: null,
          revealStartedAt: nowMs,
          revealDurationMs,
        }),
      ],
      [
        ...(settleEffect === null ? [] : [settleEffect]),
        ...(completionPayload === null ? [] : [kit.completionEffect(completionPayload)]),
      ],
    );
  },
};

/** Dispatches an already-verified phase expiry through the shared machine. */
export function expirePictionaryPhase(state: PictionaryState, nowMs: number): PictionaryDecision {
  return expireRelayPhase(
    createPictionaryRelayKit(state),
    toPictionaryRelaySlice(state),
    nowMs,
    PICTIONARY_EXPIRE_HOOKS,
  );
}
