/**
 * StageSettleCountdown — the one settle countdown sentence of a submission task: once every
 * participant has submitted, 「已全部投票，N 秒后揭晓」 in the primary ink, centred. It shows
 * nothing before the countdown is armed or once it reaches zero, where `StageSettleRescue` takes
 * over. The sentence itself is `formatSettleCountdown`.
 */
import './StageSettleCountdown.css';

import {
  formatSettleCountdown,
  type SettleSubmissionKind,
} from '@/features/room/model/formatCountdown';

interface StageSettleCountdownProps {
  /** Remaining whole seconds from `useStageDeadline`; null while no countdown is armed. */
  readonly remainingSeconds: number | null;
  /** What everyone submitted: 投票 or 出牌. */
  readonly kind: SettleSubmissionKind;
  readonly testId: string;
}

/** Renders the armed settle countdown sentence, or nothing. */
export function StageSettleCountdown({
  remainingSeconds,
  kind,
  testId,
}: StageSettleCountdownProps) {
  if (remainingSeconds === null || remainingSeconds <= 0) return null;
  return (
    <p className="stage-settle-countdown" data-testid={testId}>
      {formatSettleCountdown(remainingSeconds, kind)}
    </p>
  );
}
