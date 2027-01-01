/**
 * Relay phase clock: durations become absolute server deadlines, and
 * an expired phase dispatches by phase.
 *
 * The expiry guard sequence itself is the platform chassis
 * (`platform/room/phaseDeadline.ts`); what each gate does on failure
 * stays injected per game. This module receives a state whose
 * revision the caller has already verified and performs only the
 * phase dispatch: answering settles, transition is resolved by the
 * game's injected continuation (the games part ways here — next
 * step or gallery entry), and gallery advances one cell.
 */

import { type Decision, type GameEffect, type GameEvent, reject } from '../../engine';
import { stageDeadlineAt } from '../settleCountdown';
import { moveRelayGallery } from './gallery';
import type { RelayEventKit, RelayRoundSlice } from './types';

/** Converts a supported duration into an absolute server deadline. */
export function relayDeadline(nowMs: number, seconds: number | null): number | null {
  return stageDeadlineAt(seconds, nowMs);
}

/**
 * The settle.due effect for a deadline the machine just wrote, or
 * null when the game has no settle channel yet, the deadline is
 * null, or no round is running. The identity is the evolved phase
 * identity: landing the phase change advances the revision by one,
 * so the pin carries the post-change revision.
 */
export function relaySettleDueEffect<TEntry, TEvent extends GameEvent, TEffect extends GameEffect>(
  kit: RelayEventKit<TEntry, TEvent, TEffect>,
  state: RelayRoundSlice<TEntry>,
  stepIndex: number,
  deadlineAt: number | null,
): TEffect | null {
  if (kit.settleDueEffect === undefined || deadlineAt === null || state.roundId === null) {
    return null;
  }
  return kit.settleDueEffect({
    roundId: state.roundId,
    phaseRevision: state.phaseRevision + 1,
    stepIndex,
    deadlineAt,
  });
}

/** Game continuation for an expired transition phase: next step or gallery entry. */
export interface RelayExpireHooks<
  TEntry,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  TState extends RelayRoundSlice<TEntry> = RelayRoundSlice<TEntry>,
> {
  resolveTransition(
    kit: RelayEventKit<TEntry, TEvent, TEffect>,
    state: TState,
    nowMs: number,
  ): Decision<TEvent, TEffect>;
}

/** Dispatches an already-verified phase expiry by the current phase. */
export function expireRelayPhase<
  TEntry,
  TEvent extends GameEvent,
  TEffect extends GameEffect,
  TState extends RelayRoundSlice<TEntry>,
>(
  kit: RelayEventKit<TEntry, TEvent, TEffect>,
  state: TState,
  nowMs: number,
  hooks: RelayExpireHooks<TEntry, TEvent, TEffect, TState>,
): Decision<TEvent, TEffect> {
  switch (state.phase) {
    case 'answering': {
      const deadlineAt = relayDeadline(nowMs, kit.shape.transitionDurationSeconds);
      const events = [kit.phaseChanged('transition', deadlineAt, state.stepIndex, null)];
      const effect = relaySettleDueEffect(kit, state, state.stepIndex, deadlineAt);
      if (state.stepIndex === kit.shape.numberOfPlayers - 1 && kit.roundCompleted !== undefined) {
        events.push(kit.roundCompleted(nowMs));
      }
      return kit.commit(events, effect === null ? [] : [effect]);
    }
    case 'transition':
      return hooks.resolveTransition(kit, state, nowMs);
    case 'gallery':
      return moveRelayGallery(kit, state, 1, nowMs);
    default:
      return reject(kit.reasons.phase);
  }
}
