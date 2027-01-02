/**
 * Relay tasks: per-seat task resolution, and submissions.
 *
 * The task projection is the privacy boundary of the machine: a seat
 * sees only the immediately previous entry of its current chain. The
 * previous entry is stripped by a game-supplied function — what of an
 * entry may cross the boundary is content, the boundary itself is
 * mechanism.
 *
 * Readiness carries no content. Only the collection window accepts entries.
 */

import {
  type CommandContext,
  type Decision,
  type GameCompletionPayload,
  type GameEffect,
  type GameEvent,
  reject,
  requireHost,
} from '../../engine';
import { resolveActingSeat } from '../actingSeat';
import { rejectIfPastDeadline } from '../phaseDeadline';
import { decideSettleCountdownArm } from '../settleCountdown';
import { relayDeadline, relaySettleDueEffect } from './clock';
import type {
  RelayActorSlice,
  RelayEventKit,
  RelayRoundSlice,
  RelayTask,
  RelayTaskCommand,
  RelayTaskIdentity,
} from './types';

/** Resolves a seat's current task without exposing the chain's earlier entries. */
export function getRelayTaskForSeat<TEntry, TPrevious>(
  state: RelayRoundSlice<TEntry>,
  seat: number,
  numberOfPlayers: number,
  stripPreviousEntry: (entry: TEntry) => TPrevious,
): RelayTask<TPrevious> | null {
  if (state.roundId === null || !['answering', 'transition'].includes(state.phase)) return null;
  const seatIndex = state.seatOrder.indexOf(seat);
  if (seatIndex < 0) return null;
  const offset = state.stepOffsets[state.stepIndex];
  if (offset === undefined) throw new Error('Relay task offset missing');
  const chain = state.chains[(seatIndex - offset + numberOfPlayers) % numberOfPlayers];
  if (chain === undefined) throw new Error('Relay task chain missing');
  const previousEntry = state.stepIndex === 0 ? null : chain.entries[state.stepIndex - 1];
  if (previousEntry === undefined) throw new Error('Relay previous entry missing');
  return {
    roundId: state.roundId,
    stepIndex: state.stepIndex,
    chainId: chain.id,
    authorSeat: seat,
    previousEntry: previousEntry === null ? null : stripPreviousEntry(previousEntry),
    isSubmitted: state.readySeats.includes(seat) || chain.entries.length > state.stepIndex,
  };
}

/** A task gate pass: the acting seat and its resolved current task. */
export interface RelayTaskGatePass<TPrevious> {
  readonly seat: number;
  readonly task: RelayTask<TPrevious>;
}

/**
 * The gate order every relay task decision runs first: phase,
 * deadline, acting seat, task identity. Returns the
 * acting seat and its current task on a pass, or the rejection the
 * first failed gate raises. `identity` is the command's claimed task
 * identity, or null when the caller carries none — a game resolving
 * the seat's own current task, its identity already bound at its
 * decide entry.
 */
export function resolveRelayTaskGate<
  TEntry,
  TPrevious,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
>(
  kit: RelayEventKit<TEntry, TEvent, TEffect>,
  state: RelayRoundSlice<TEntry> & RelayActorSlice,
  identity: RelayTaskIdentity | null,
  context: CommandContext,
  stripPreviousEntry: (entry: TEntry) => TPrevious,
): RelayTaskGatePass<TPrevious> | Decision<TEvent, TEffect> {
  if (state.phase !== 'answering' || !state.collecting) return reject(kit.reasons.phase);
  const lateRejection = rejectIfPastDeadline<TEvent, TEffect>(
    state.deadlineAt,
    context.nowMs,
    kit.reasons.taskExpired ?? kit.reasons.task,
  );
  if (lateRejection !== null) return lateRejection;
  const acting = resolveActingSeat(state, kit.shape.numberOfPlayers, context);
  if (acting.kind === 'rejected') return reject(acting.reason);
  const seat = acting.value;
  const task = getRelayTaskForSeat(state, seat, kit.shape.numberOfPlayers, stripPreviousEntry);
  if (task === null || task.isSubmitted) return reject(kit.reasons.task);
  if (
    identity !== null &&
    (identity.roundId !== task.roundId ||
      identity.stepIndex !== task.stepIndex ||
      identity.chainId !== task.chainId)
  )
    return reject(kit.reasons.task);
  return { seat, task };
}

/** Game-supplied pieces of a task decision: content validation, entry building. */
export interface RelayTaskHooks<TEntry, TPrevious> {
  /** Strips a previous entry to what the next author may see (privacy boundary). */
  readonly stripPreviousEntry: (entry: TEntry) => TPrevious;
  /** Null represents an explicit skip, not a blank text entry. */
  readonly validateSubmission: (text: string | null, seat: number) => boolean;
  /**
   * The entry kind a step expects, when a game's steps are not all
   * text: text submissions land only on steps expecting 'text'.
   * Omitted by games whose steps all take text.
   */
  readonly expectedKind?: (stepIndex: number) => string;
  /** Builds the game's entry for a text or empty submission. */
  readonly buildEntry: (
    submission: { readonly kind: 'text'; readonly text: string } | { readonly kind: 'empty' },
    seat: number,
    context: CommandContext,
    task: RelayTask<TPrevious>,
  ) => TEntry;
}

/** Readiness is reversible until the first unanimous receipt. Skip is host-only, after lock. */
export function decideRelayProgress<TEntry, TEvent extends GameEvent, TEffect extends GameEffect>(
  kit: RelayEventKit<TEntry, TEvent, TEffect>,
  state: RelayRoundSlice<TEntry> & RelayActorSlice,
  command: { roundId: string; stepIndex: number } & ({ ready: boolean } | { seat: number }),
  context: CommandContext,
  missed: (seat: number) => TEntry,
): Decision<TEvent, TEffect> {
  if (
    state.phase !== 'answering' ||
    command.roundId !== state.roundId ||
    command.stepIndex !== state.stepIndex
  )
    return reject(kit.reasons.task);
  if ('seat' in command) {
    const denied = requireHost<TEvent, TEffect>(context, state.hostUserId);
    if (denied) return denied;
    const task = getRelayTaskForSeat(state, command.seat, kit.shape.numberOfPlayers, () => null);
    if (!state.collecting || !task || task.isSubmitted) return reject(kit.reasons.task);
    return submitRelayEntry(kit, state, task.chainId, missed(command.seat), context.nowMs);
  }
  const acting = resolveActingSeat(state, kit.shape.numberOfPlayers, context);
  if (acting.kind === 'rejected') return reject(acting.reason);
  if (
    state.collecting ||
    state.readySeats.length === kit.shape.numberOfPlayers ||
    (state.deadlineAt !== null && context.nowMs >= state.deadlineAt) ||
    state.readySeats.includes(acting.value) === command.ready
  )
    return reject(kit.reasons.task);
  const seats = command.ready
    ? [...state.readySeats, acting.value]
    : state.readySeats.filter((seat) => seat !== acting.value);
  const events = [kit.progress(seats, false)];
  const arm = decideSettleCountdownArm({
    complete: seats.length === kit.shape.numberOfPlayers,
    armedDeadlineAt: null,
    nowMs: context.nowMs,
  });
  if (arm.type === 'noop') return kit.commit(events);
  events.push(kit.phaseChanged('answering', arm.deadlineAt, state.stepIndex, null));
  const effect = relaySettleDueEffect(kit, state, state.stepIndex, arm.deadlineAt);
  return kit.commit(events, effect === null ? [] : [effect]);
}

/** Also used by drawing commits, never by an in-flight upload reservation. */
export function submitRelayEntry<TEntry, TEvent extends GameEvent, TEffect extends GameEffect>(
  kit: RelayEventKit<TEntry, TEvent, TEffect>,
  state: RelayRoundSlice<TEntry>,
  chainId: string,
  entry: TEntry,
  nowMs: number,
): Decision<TEvent, TEffect> {
  if (
    !state.collecting ||
    state.phase !== 'answering' ||
    !state.chains.some((chain) => chain.id === chainId && chain.entries.length === state.stepIndex)
  )
    return reject(kit.reasons.task);
  const events = [kit.entryAppended(chainId, entry)];
  if (state.readySeats.length + 1 !== kit.shape.numberOfPlayers) return kit.commit(events);
  const deadlineAt = relayDeadline(nowMs, kit.shape.transitionDurationSeconds);
  events.push(kit.phaseChanged('transition', deadlineAt, state.stepIndex, null));
  if (state.stepIndex === kit.shape.numberOfPlayers - 1 && kit.roundCompleted)
    events.push(kit.roundCompleted(nowMs));
  const effect = relaySettleDueEffect(kit, state, state.stepIndex, deadlineAt);
  return kit.commit(events, effect === null ? [] : [effect]);
}

export function decideRelayTask<
  TEntry,
  TPrevious,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  TCompletionPayload extends GameCompletionPayload = GameCompletionPayload,
>(
  kit: RelayEventKit<TEntry, TEvent, TEffect, TCompletionPayload>,
  state: RelayRoundSlice<TEntry> & RelayActorSlice,
  command: RelayTaskCommand,
  context: CommandContext,
  hooks: RelayTaskHooks<TEntry, TPrevious>,
): Decision<TEvent, TEffect> {
  const gated = resolveRelayTaskGate(kit, state, command, context, hooks.stripPreviousEntry);
  if ('kind' in gated) return gated;
  const { seat, task } = gated;
  if (
    command.kind === 'text' &&
    hooks.expectedKind !== undefined &&
    hooks.expectedKind(state.stepIndex) !== 'text'
  )
    return reject(kit.reasons.task);
  if (!hooks.validateSubmission(command.kind === 'text' ? command.text : null, seat))
    return reject(kit.reasons.text);
  const entry = hooks.buildEntry(
    command.kind === 'text' ? { kind: 'text', text: command.text } : { kind: 'empty' },
    seat,
    context,
    task,
  );
  return submitRelayEntry(kit, state, task.chainId, entry, context.nowMs);
}
