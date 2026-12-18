/**
 * Settle countdown chassis: the one arm decision every
 * "all submitted -> arm -> settle on expiry" round close runs.
 *
 * Moved from the werewolf wolf vote timer decision
 * (`games/werewolf/domain/handlers/progressionEvaluator.ts`,
 * `decideWolfVoteTimerAction`); werewolf is the baseline
 * implementation and now calls this skeleton like every other
 * adopter. The decision is a pure function of three facts the
 * caller supplies: whether the submission set is complete, the
 * deadline a previous arm left behind (null when unarmed), and
 * the current time.
 *
 * One rule for every adopter: the countdown is armed once, when
 * the submission set first becomes complete. A submission changed
 * while armed is accepted but keeps the armed deadline, so the
 * skeleton decides set only for an unarmed point and every
 * adopter applies the outcome as decided; settle.due is therefore
 * emitted exactly once per arming without a per-game guard.
 *
 * Everything else stays injected per game: the completeness
 * predicate (a game's predicate may fail fast on corrupt state;
 * the skeleton never swallows that), the arming landing form
 * (werewolf appends deadline state actions; avalon emits an event
 * plus a settle.due effect), and the settlement function itself.
 *
 * Adopters are registered per access point in
 * `__tests__/settleCountdown.contract.test.ts`, together with each
 * point's clear reachability and the no-manual-close weld.
 */

/** Settle countdown in milliseconds, shared by every adopter. */
export const SETTLE_COUNTDOWN_MS = 5000;

/** Result type for the settle countdown arm decision pure function. */
export type SettleCountdownArmAction =
  { type: 'set'; deadlineAt: number } | { type: 'clear' } | { type: 'noop' };

/** Inputs for {@link decideSettleCountdownArm}. */
export interface SettleCountdownArmInput {
  /** Whether every required submission for this access point is in. */
  readonly complete: boolean;
  /** The deadline a previous arm set, or null when no countdown is armed. */
  readonly armedDeadlineAt: number | null;
  /** Current time (epoch ms) the decision is made at. */
  readonly nowMs: number;
  /** Countdown length override; defaults to {@link SETTLE_COUNTDOWN_MS}. */
  readonly countdownMs?: number;
}

/**
 * Decide the settle countdown arm action (pure function).
 *
 * | complete | armedDeadlineAt | Action |
 * |----------|-----------------|--------|
 * | true     | null            | set (arm) |
 * | true     | non-null        | noop (keep the armed deadline; a changed submission never re-arms) |
 * | false    | non-null        | clear (completion retracted after arming) |
 * | false    | null            | noop |
 *
 * Any successful submit calls this function; noop always means the countdown state stays as it is.
 */
export function decideSettleCountdownArm(input: SettleCountdownArmInput): SettleCountdownArmAction {
  const countdownMs = input.countdownMs ?? SETTLE_COUNTDOWN_MS;
  if (input.complete) {
    if (input.armedDeadlineAt !== null) return { type: 'noop' };
    return { type: 'set', deadlineAt: input.nowMs + countdownMs };
  }
  if (input.armedDeadlineAt !== null) return { type: 'clear' };
  return { type: 'noop' };
}
