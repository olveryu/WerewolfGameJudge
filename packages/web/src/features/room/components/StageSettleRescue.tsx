/**
 * StageSettleRescue — the one host self-rescue / waiting display for an
 * overdue stage deadline (D3 follow-up).
 *
 * The overdue decision lives once in `useStageDeadline` (`isOverdue`:
 * deadline passed + its grace); this component only renders it. It shows
 * nothing while the countdown runs or without a deadline. At zero it
 * shows the optional waiting sentence — before the grace elapses that is all
 * (the server alarm can arrive seconds late). Once overdue, a shared status
 * replaces that sentence unless the HUD owns it. Hosts can retry through
 * `<game>.phase.retrySettle`; non-hosts see who can act instead.
 * Rejections surface through the room's submit pipeline.
 */
import './StageSettleRescue.css';

import { Button } from '@/components/Button';
import { InkIcon } from '@/components/InkIcon';
import type { SubmitKey } from '@/components/keyPress';
import { TESTIDS } from '@/testids';

interface StageSettleRescueProps {
  /** Remaining whole seconds; null without a deadline. */
  readonly remainingSeconds: number | null;
  /** From `useStageDeadline`: the deadline passed and the grace elapsed. */
  readonly isOverdue: boolean;
  /** Only the host sees the retry button. */
  readonly isHost: boolean;
  /**
   * The retry key, submitting the game's `<game>.phase.retrySettle` command through
   * `commandSubmitKey`: busy while its own command runs, held while another one does.
   */
  readonly retryKey: SubmitKey;
  /** Null when the HUD already displays the settlement status. */
  readonly waitingLabel: string | null;
}

/** Renders the waiting sentence at zero and the host retry once the settle is overdue. */
export function StageSettleRescue({
  remainingSeconds,
  isOverdue,
  isHost,
  retryKey,
  waitingLabel,
}: StageSettleRescueProps) {
  if (remainingSeconds === null || remainingSeconds > 0) return null;
  if (waitingLabel === null && !isOverdue) return null;
  let message = waitingLabel;
  if (isOverdue && waitingLabel !== null) {
    message = isHost ? '尚未进入下一阶段' : '尚未进入下一阶段，等待房主处理';
  }
  return (
    <div className="stage-settle-rescue" data-testid={TESTIDS.stageSettleRescue}>
      {message !== null && <p className="stage-settle-rescue-waiting">{message}</p>}
      {isOverdue && isHost && (
        <Button
          variant="soft"
          size="sm"
          submit={retryKey}
          data-testid={TESTIDS.stageSettleRescueRetryButton}
        >
          <InkIcon name="loop" />
          重新推进
        </Button>
      )}
      {message === null && !isHost && <p className="stage-settle-rescue-hint">等待房主处理</p>}
    </div>
  );
}
