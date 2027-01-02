export const SETTLE_COUNTDOWN_MS = 5000;

export type SettleCountdownArmAction = { type: 'set'; deadlineAt: number } | { type: 'noop' };

export interface SettleCountdownArmInput {
  readonly complete: boolean;
  readonly armedDeadlineAt: number | null;
  readonly nowMs: number;
}

/** Anchors a timed stage to the server clock, leaving unlimited stages unarmed. */
export function stageDeadlineAt(seconds: number | null, nowMs: number): number | null {
  return seconds === null ? null : nowMs + seconds * 1000;
}

/** Completion can shorten a stage deadline, but never extend it on resubmission. */
export function decideSettleCountdownArm(input: SettleCountdownArmInput): SettleCountdownArmAction {
  if (!input.complete) return { type: 'noop' };
  const deadlineAt = input.nowMs + SETTLE_COUNTDOWN_MS;
  if (input.armedDeadlineAt !== null && input.armedDeadlineAt <= deadlineAt)
    return { type: 'noop' };
  return { type: 'set', deadlineAt };
}
