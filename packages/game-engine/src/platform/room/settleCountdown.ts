export const SETTLE_COUNTDOWN_MS = 5000;

export type SettleCountdownArmAction = { type: 'set'; deadlineAt: number } | { type: 'noop' };

export interface SettleCountdownArmInput {
  readonly complete: boolean;
  readonly armedDeadlineAt: number | null;
  readonly nowMs: number;
}

/**
 * Only the first complete submission set schedules settlement. Replacements
 * keep the original effect and deadline; only a phase change disarms it.
 */
export function decideSettleCountdownArm(input: SettleCountdownArmInput): SettleCountdownArmAction {
  if (!input.complete || input.armedDeadlineAt !== null) return { type: 'noop' };
  return { type: 'set', deadlineAt: input.nowMs + SETTLE_COUNTDOWN_MS };
}
