/**
 * ReadyCountdownStatus — the line above a 「完成编辑 / 继续编辑」 key in an untimed task stage (the
 * relays' answering steps, Drawbluff's artwork and fake answer). Marked done, the seat first
 * sees its waiting line; once every seat is done the engine arms the shared 5 s settle countdown
 * (`platform/room/readyCountdown.ts`) and the line becomes the shared countdown sentence
 * 「已全部完成，N 秒后交稿」 for every seat, done or not, right beside the key that withdraws.
 */

import { useStageDeadline } from '@/features/room/hooks/useStageDeadline';
import { TESTIDS } from '@/testids';

import { RoomWaitingCard } from './RoomWaitingCard';
import { StageSettleCountdown } from './StageSettleCountdown';

export function ReadyCountdownStatus({
  isReady,
  deadlineAt,
  waitingTitle,
  waitingTestId,
}: {
  /** Whether this seat is marked done. */
  readonly isReady: boolean;
  /** The stage's armed settle countdown, or null while someone is still editing. */
  readonly deadlineAt: number | null;
  readonly waitingTitle: string;
  readonly waitingTestId: string;
}) {
  const { remainingSeconds } = useStageDeadline({ deadlineAt });
  if (remainingSeconds !== null && remainingSeconds > 0) {
    return (
      <StageSettleCountdown
        remainingSeconds={remainingSeconds}
        kind="完成"
        outcome="交稿"
        testId={TESTIDS.roomReadySettleCountdown}
      />
    );
  }
  if (!isReady) return null;
  return <RoomWaitingCard variant="inline" title={waitingTitle} testId={waitingTestId} />;
}
