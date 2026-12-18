/**
 * Relay tasks: per-seat task resolution, readiness and submissions.
 *
 * The task projection is the privacy boundary of the machine: a seat
 * sees only the immediately previous entry of its current chain. The
 * previous entry is stripped by a game-supplied function — what of an
 * entry may cross the boundary is content, the boundary itself is
 * mechanism.
 *
 * Readiness (「完成编辑 / 继续编辑」) runs the shared ready countdown
 * (`platform/room/readyCountdown.ts`): answering is untimed, every
 * seat done arms the 5 s settle countdown, a withdrawal clears it, and
 * only its expiry moves the step into settling (collection).
 *
 * Submission decisions run one gate order for every relay game:
 * phase, deadline, actor (host takeover of a bot seat, or the actor's
 * own seat), task identity, duplicate, then any game-owned submission
 * gate (expected entry kind, in-flight work). When the last missing entry of
 * a step lands, the step advances into a timed transition; what a
 * completed final step fires (the round-completed event and the
 * settlement effect) is injected per game, because the event and
 * effect shapes are game-owned — both games fire it from this
 * point, in the decision that lands the final step's last entry.
 *
 * The gate order and the landing tail are also exported on their own
 * (`resolveRelayTaskGate`, `appendRelayEntryTail`) for the one path
 * that cannot travel the whole decision: a game whose entry is built
 * outside the machine (Pictionary's drawing commit, an upload
 * callback keyed by submission id) runs the same gates for its
 * reservation and the same tail for its landing, so the order and
 * the tail still exist exactly once.
 */

import {
  type CommandContext,
  type Decision,
  type GameCompletionPayload,
  type GameEffect,
  type GameEvent,
  reject,
} from '../../engine';
import { resolveActingSeat } from '../actingSeat';
import { rejectIfPastDeadline } from '../phaseDeadline';
import { decideReadyCountdown } from '../readyCountdown';
import { relayDeadline, relaySettleDueEffect } from './clock';
import type {
  RelayActorSlice,
  RelayEventKit,
  RelayPhase,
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
  if (state.roundId === null || !['answering', 'settling', 'transition'].includes(state.phase))
    return null;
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
    isSubmitted: chain.entries.length > state.stepIndex,
  };
}

/** A task gate pass: the acting seat and its resolved current task. */
export interface RelayTaskGatePass<TPrevious> {
  readonly seat: number;
  readonly task: RelayTask<TPrevious>;
}

/**
 * The gate order every relay task decision runs first: phase,
 * deadline, acting seat, task identity, duplicate. Returns the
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
  phase: RelayPhase,
  identity: RelayTaskIdentity | null,
  context: CommandContext,
  stripPreviousEntry: (entry: TEntry) => TPrevious,
): RelayTaskGatePass<TPrevious> | Decision<TEvent, TEffect> {
  if (state.phase !== phase) return reject(kit.reasons.phase);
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
  if (task === null) return reject(kit.reasons.task);
  if (
    identity !== null &&
    (identity.roundId !== task.roundId ||
      identity.stepIndex !== task.stepIndex ||
      identity.chainId !== task.chainId)
  )
    return reject(kit.reasons.task);
  if (task.isSubmitted) return reject(kit.reasons.submitted);
  return { seat, task };
}

/** Game-supplied pieces of a task decision: content validation, entry building, completion. */
export interface RelayTaskHooks<
  TEntry,
  TPrevious,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  TCompletionPayload extends GameCompletionPayload = GameCompletionPayload,
> {
  /** Strips a previous entry to what the next author may see (privacy boundary). */
  readonly stripPreviousEntry: (entry: TEntry) => TPrevious;
  /** The game's own text rule; shared code only decides where rejection lands. */
  readonly validateText: (text: string) => boolean;
  /**
   * The entry kind a step expects, when a game's steps are not all
   * text: text submissions land only on steps expecting 'text'.
   * Omitted by games whose steps all take text.
   */
  readonly expectedKind?: (stepIndex: number) => string;
  /**
   * Extra game-owned submission gate (for example in-flight work
   * that already claims the seat's submission), checked after the
   * duplicate gate and before content validation; returns the
   * game's rejection reason or null to let the submission through.
   */
  readonly submissionRejection?: (seat: number) => string | null;
  /** Builds the game's entry for a text or empty submission. */
  readonly buildEntry: (
    submission: { readonly kind: 'text'; readonly text: string } | { readonly kind: 'empty' },
    seat: number,
    context: CommandContext,
    task: RelayTask<TPrevious>,
  ) => TEntry;
  /**
   * Fires when the final step's last entry lands: the game's
   * round-completed event and settlement effect. Injected because
   * the event and effect shapes are game-owned.
   */
  readonly onRoundCompleted: (
    kit: RelayEventKit<TEntry, TEvent, TEffect, TCompletionPayload>,
    state: RelayRoundSlice<TEntry> & RelayActorSlice,
    appended: readonly { readonly chainId: string; readonly entry: TEntry }[],
    nowMs: number,
  ) => { readonly events: readonly TEvent[]; readonly effects: readonly TEffect[] };
}

/**
 * The tail of an entry landing, callable on its own for an entry
 * built outside the machine: once the step's last missing entry
 * lands, the step advances into a timed transition, and a completed
 * final step fires the game's injected round completion. The caller
 * supplies its own first event (the machine's `entryAppended`
 * factory output for machine submissions; a game's own submitted
 * event when its entry carries more, such as a submission id).
 */
export function appendRelayEntryTail<
  TEntry,
  TPrevious,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  TCompletionPayload extends GameCompletionPayload = GameCompletionPayload,
>(
  kit: RelayEventKit<TEntry, TEvent, TEffect, TCompletionPayload>,
  state: RelayRoundSlice<TEntry> & RelayActorSlice,
  firstEvent: TEvent,
  appended: { readonly chainId: string; readonly entry: TEntry },
  nowMs: number,
  hooks: RelayTaskHooks<TEntry, TPrevious, TEvent, TEffect, TCompletionPayload>,
): Decision<TEvent, TEffect> {
  const events: TEvent[] = [firstEvent];
  const effects: TEffect[] = [];
  const submitted =
    state.chains.filter((chain) => chain.entries.length > state.stepIndex).length + 1;
  if (submitted === kit.shape.numberOfPlayers) {
    const transitionDeadline = relayDeadline(nowMs, kit.shape.transitionDurationSeconds);
    events.push(kit.phaseChanged('transition', transitionDeadline, state.stepIndex, null));
    const settleEffect = relaySettleDueEffect(kit, state, state.stepIndex, transitionDeadline);
    if (settleEffect !== null) effects.push(settleEffect);
    if (state.stepIndex === kit.shape.numberOfPlayers - 1) {
      const completion = hooks.onRoundCompleted(kit, state, [appended], nowMs);
      events.push(...completion.events);
      effects.push(...completion.effects);
    }
  }
  return kit.commit(events, effects);
}

function appendRelayEntry<
  TEntry,
  TPrevious,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  TCompletionPayload extends GameCompletionPayload = GameCompletionPayload,
>(
  kit: RelayEventKit<TEntry, TEvent, TEffect, TCompletionPayload>,
  state: RelayRoundSlice<TEntry> & RelayActorSlice,
  appended: { readonly chainId: string; readonly entry: TEntry },
  nowMs: number,
  hooks: RelayTaskHooks<TEntry, TPrevious, TEvent, TEffect, TCompletionPayload>,
): Decision<TEvent, TEffect> {
  return appendRelayEntryTail(
    kit,
    state,
    kit.entryAppended(appended.chainId, appended.entry),
    appended,
    nowMs,
    hooks,
  );
}

/** Decides authenticated readiness or a final submission, rejecting stale identity and duplicates. */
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
  hooks: RelayTaskHooks<TEntry, TPrevious, TEvent, TEffect, TCompletionPayload>,
): Decision<TEvent, TEffect> {
  const phase = command.kind === 'ready' ? 'answering' : 'settling';
  const gated = resolveRelayTaskGate(kit, state, phase, command, context, hooks.stripPreviousEntry);
  if ('kind' in gated) return gated;
  const { seat, task } = gated;
  if (command.kind === 'ready') {
    // The step is untimed: every seat done arms the shared settle countdown,
    // a withdrawal while it runs clears it, and its expiry collects.
    const decision = decideReadyCountdown({
      readySeats: state.readySeats,
      seat,
      isReady: command.isReady,
      requiredCount: kit.shape.numberOfPlayers,
      armedDeadlineAt: state.deadlineAt,
      nowMs: context.nowMs,
    });
    if (decision.kind === 'rejected') return reject(decision.reason);
    if (decision.kind === 'unchanged') return kit.commit([]);
    // A ready change lands without a phase change, so the pin keeps the current revision.
    const settleEffect = decision.armed
      ? relaySettleDueEffect(kit, state, state.stepIndex, decision.deadlineAt, state.phaseRevision)
      : null;
    return kit.commit(
      [kit.taskReady(seat, command.isReady, decision.deadlineAt)],
      settleEffect === null ? [] : [settleEffect],
    );
  }
  if (
    command.kind === 'text' &&
    hooks.expectedKind !== undefined &&
    hooks.expectedKind(state.stepIndex) !== 'text'
  )
    return reject(kit.reasons.task);
  if (hooks.submissionRejection !== undefined) {
    const reason = hooks.submissionRejection(seat);
    if (reason !== null) return reject(reason);
  }
  if (command.kind === 'text' && !hooks.validateText(command.text)) return reject(kit.reasons.text);
  const entry = hooks.buildEntry(
    command.kind === 'text' ? { kind: 'text', text: command.text } : { kind: 'empty' },
    seat,
    context,
    task,
  );
  return appendRelayEntry(kit, state, { chainId: task.chainId, entry }, context.nowMs, hooks);
}
