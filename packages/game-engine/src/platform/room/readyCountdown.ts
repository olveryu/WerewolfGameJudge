/**
 * Ready countdown chassis: the one 「完成编辑 / 继续编辑」 decision every
 * untimed task stage runs (the two relays' answering steps, Drawbluff's
 * artwork and fake answer stages).
 *
 * A seat drafts locally and marks itself done (「完成编辑」) or withdraws
 * (「继续编辑」). The stage itself has no time limit: once every required
 * seat is done, the shared settle countdown (`decideSettleCountdownArm`)
 * arms a 5 s deadline; a withdrawal while it runs clears it, and the
 * next complete ready set arms it again. The stage collects only when
 * that deadline expires. A ready change at or after the deadline is the
 * late submission the caller's deadline gate (`rejectIfPastDeadline`)
 * already rejects, so this decision never sees one.
 *
 * What stays with the caller: the actor and task gates in front of
 * this decision, the event that lands the outcome (it carries the
 * deadline the decision leaves behind), the settle.due effect for a
 * fresh arm, and what collection means once the deadline expires.
 * `validateReady` is the optional 「完成时校验」: a game that must reject
 * a done mark for its content (Drawbluff's duplicate answer) checks it
 * there, before the seat counts as done; withdrawing is never checked.
 *
 * The ready set has one canonical order platform-wide: strictly
 * ascending by seat (`applyReadySeat`).
 */

import { decideSettleCountdownArm } from './settleCountdown';

/**
 * Lands one seat's ready change on a strictly ascending ready set: a
 * ready seat is inserted at its sorted position, never appended in
 * arrival order.
 */
export function applyReadySeat(
  readySeats: readonly number[],
  seat: number,
  isReady: boolean,
): readonly number[] {
  if (!isReady) return readySeats.filter((ready) => ready !== seat);
  if (readySeats.includes(seat)) return readySeats;
  const index = readySeats.findIndex((ready) => ready > seat);
  return index === -1
    ? [...readySeats, seat]
    : [...readySeats.slice(0, index), seat, ...readySeats.slice(index)];
}

/** Inputs for {@link decideReadyCountdown}. */
export interface ReadyCountdownInput {
  /** The stage's ready set before this change, strictly ascending. */
  readonly readySeats: readonly number[];
  readonly seat: number;
  /** True for 「完成编辑」, false for 「继续编辑」. */
  readonly isReady: boolean;
  /** How many seats must be done before the countdown arms. */
  readonly requiredCount: number;
  /** The countdown deadline a previous complete ready set armed, or null. */
  readonly armedDeadlineAt: number | null;
  readonly nowMs: number;
  /**
   * 「完成时校验」: the game's rejection reason for marking this seat
   * done, or null to accept. Called only for a done mark that changes
   * the ready set.
   */
  readonly validateReady?: () => string | null;
}

/** The outcome of one ready change. */
export type ReadyCountdownDecision =
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'rejected'; readonly reason: string }
  | {
      readonly kind: 'changed';
      readonly readySeats: readonly number[];
      /** The countdown deadline after this change: armed, kept, or cleared (null). */
      readonly deadlineAt: number | null;
      /** True when this change armed a fresh deadline: the caller schedules its settle.due. */
      readonly armed: boolean;
    };

/** Decides one seat's 「完成编辑 / 继续编辑」 and the settle countdown it leaves behind. */
export function decideReadyCountdown(input: ReadyCountdownInput): ReadyCountdownDecision {
  if (input.readySeats.includes(input.seat) === input.isReady) return { kind: 'unchanged' };
  if (input.isReady && input.validateReady !== undefined) {
    const reason = input.validateReady();
    if (reason !== null) return { kind: 'rejected', reason };
  }
  const readySeats = applyReadySeat(input.readySeats, input.seat, input.isReady);
  const action = decideSettleCountdownArm({
    complete: readySeats.length >= input.requiredCount,
    armedDeadlineAt: input.armedDeadlineAt,
    nowMs: input.nowMs,
  });
  return {
    kind: 'changed',
    readySeats,
    deadlineAt:
      action.type === 'set'
        ? action.deadlineAt
        : action.type === 'clear'
          ? null
          : input.armedDeadlineAt,
    armed: action.type === 'set',
  };
}
