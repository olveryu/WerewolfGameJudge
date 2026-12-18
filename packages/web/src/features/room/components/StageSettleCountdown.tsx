/**
 * StageSettleCountdown — the one settle countdown sentence of a submission task: once every
 * participant has submitted, 「已全部投票，N 秒后揭晓」 in the primary ink, centred, right beside
 * the keys that submit or change the submission (the action zone, a vote dialog, a stage task).
 * The room's status bar shows only progress, never this sentence. It shows nothing before the
 * countdown is armed or once it reaches zero, where `StageSettleRescue` takes over. The sentence
 * itself is `formatSettleCountdown`.
 */
import './StageSettleCountdown.css';

import { useStageDeadline } from '@/features/room/hooks/useStageDeadline';
import {
  formatSettleCountdown,
  type SettleOutcome,
  type SettleSubmissionKind,
} from '@/features/room/model/formatCountdown';
import type { RoomSettleCountdown } from '@/features/room/model/RoomPlayerActions';

interface StageSettleCountdownProps {
  /** Remaining whole seconds from `useStageDeadline`; null while no countdown is armed. */
  readonly remainingSeconds: number | null;
  /** What everyone submitted: 投票, 出牌 or 完成 (编辑). */
  readonly kind: SettleSubmissionKind;
  /** What happens at zero; defaults to 揭晓. */
  readonly outcome?: SettleOutcome;
  readonly testId: string;
  /** An extra class for the sentence, such as the action zone's scroll unit. */
  readonly className?: string;
}

/** Renders the armed settle countdown sentence, or nothing. */
export function StageSettleCountdown({
  remainingSeconds,
  kind,
  outcome,
  testId,
  className,
}: StageSettleCountdownProps) {
  if (remainingSeconds === null || remainingSeconds <= 0) return null;
  return (
    <p
      className={
        className === undefined ? 'stage-settle-countdown' : `stage-settle-countdown ${className}`
      }
      data-testid={testId}
    >
      {formatSettleCountdown(remainingSeconds, kind, outcome)}
    </p>
  );
}

/** The same sentence for a countdown handed over as data (the action zone's player section). */
export function StageSettleCountdownAt({
  countdown,
  testId,
  className,
}: {
  readonly countdown: RoomSettleCountdown;
  readonly testId: string;
  readonly className?: string;
}) {
  const { remainingSeconds } = useStageDeadline({ deadlineAt: countdown.deadlineAt });
  return (
    <StageSettleCountdown
      remainingSeconds={remainingSeconds}
      kind={countdown.kind}
      outcome={countdown.outcome}
      testId={testId}
      className={className}
    />
  );
}
