/**
 * 阿瓦隆投票结算面板（设计稿 §7 412 行）：全员可见的投票结论展示。
 *
 * 公投按座号显示赞成、反对或弃权；暗投仅汇总数量。倒计时结束后自动推进。
 */
import type {
  AvalonLastVoteResultView,
  AvalonSeatView,
} from '@game-judge/game-engine/games/avalon/public';

import type { SubmitKey } from '@/components/keyPress';
import { useOverlayContent } from '@/components/useOverlayContent';
import { RoomVoteResult } from '@/features/room/components/RoomVoteResult';
import { TESTIDS } from '@/testids';

import { avalonVoteFailImage, avalonVoteSuccessImage } from '../../assets/avalonVoteImages';
import { AvalonResultDialog } from './AvalonResultDialog';

interface AvalonVoteResultPanelProps {
  /** The settled vote; null closes the panel (the last one stays while it exits). */
  readonly result: AvalonLastVoteResultView | null;
  readonly seats: readonly AvalonSeatView[];
  readonly remainingSeconds: number | null;
  readonly isOverdue: boolean;
  readonly isHost: boolean;
  /** The host's overdue-settle retry key (a room command key). */
  readonly retryKey: SubmitKey;
}

/** 投票结算面板，自动通过时不展示投票数据。 */
export function AvalonVoteResultPanel({
  result,
  seats,
  remainingSeconds,
  isOverdue,
  isHost,
  retryKey,
}: AvalonVoteResultPanelProps) {
  const shown = useOverlayContent(result);
  if (shown.content === null) return null;
  const settled = shown.content;
  const { ballots } = settled;
  const banner = settled.automatic
    ? '最后一次组队自动通过'
    : settled.approved
      ? '组队通过'
      : `组队被否决·第 ${settled.rejectStreak} 次`;
  return (
    <AvalonResultDialog
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      banner={banner}
      bannerImageSrc={settled.approved ? avalonVoteSuccessImage : avalonVoteFailImage}
      outcome={settled.approved ? 'positive' : 'negative'}
      kind="vote"
      remainingSeconds={remainingSeconds}
      isOverdue={isOverdue}
      isHost={isHost}
      retryKey={retryKey}
    >
      {!settled.automatic && (
        <RoomVoteResult
          summaryTestId={
            ballots === null ? TESTIDS.avalonVoteResultCounts : TESTIDS.avalonVoteResultSummary
          }
          approve={settled.approveCount}
          reject={settled.rejectCount}
          abstain={settled.abstainCount}
          ballots={
            ballots === null
              ? null
              : seats
                  .toSorted((a, b) => a.seat - b.seat)
                  .map(({ seat }) => ({
                    seat,
                    choice: ballots[seat] ?? 'abstain',
                    testId: TESTIDS.avalonVoteResultRow(seat),
                  }))
          }
        />
      )}
    </AvalonResultDialog>
  );
}
