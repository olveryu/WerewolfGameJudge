/**
 * 阿瓦隆投票结算面板（设计稿 §7 412 行）：全员可见的投票结论展示。
 *
 * 结论横幅（组队通过 / 组队被否决·第 N 次）+ 公投逐人投票（座位号·名字·赞成/反对/弃权）/
 * 暗投仅汇总数量。所有座位确认后进入下一阶段。
 */
import type {
  AvalonBallot,
  AvalonLastVoteResultView,
  AvalonSeatView,
} from '@game-judge/game-engine/games/avalon/public';

import type { SubmitKey } from '@/components/keyPress';
import { PlacedHeading } from '@/components/SectionHeading';
import { useOverlayContent } from '@/components/useOverlayContent';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { TESTIDS } from '@/testids';

import { avalonVoteFailImage, avalonVoteSuccessImage } from '../../assets/avalonVoteImages';
import { AvalonPlayerFace } from './AvalonPlayerFace';
import { AvalonResultDialog } from './AvalonResultDialog';

const BALLOT_LABEL: Record<AvalonBallot, string> = {
  approve: '赞成',
  reject: '反对',
};

interface AvalonVoteResultPanelProps {
  /** The settled vote; null closes the panel (the last one stays while it exits). */
  readonly result: AvalonLastVoteResultView | null;
  readonly seats: readonly AvalonSeatView[];
  readonly seatSource: RoomSeatDataSource;
  readonly remainingSeconds: number | null;
  readonly isOverdue: boolean;
  readonly isHost: boolean;
  /** The host's overdue-settle retry key (a room command key). */
  readonly retryKey: SubmitKey;
}

/** 投票结算面板，展示确认进度并等待全员确认。 */
export function AvalonVoteResultPanel({
  result,
  seats,
  seatSource,
  remainingSeconds,
  isOverdue,
  isHost,
  retryKey,
}: AvalonVoteResultPanelProps) {
  const shown = useOverlayContent(result);
  if (shown.content === null) return null;
  const settled = shown.content;
  const orderedSeats = seats.toSorted((a, b) => a.seat - b.seat);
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
        <p
          className="avalon-result-summary"
          data-testid={
            settled.ballots === null
              ? TESTIDS.avalonVoteResultCounts
              : TESTIDS.avalonVoteResultSummary
          }
        >
          {settled.ballots !== null && '汇总：'}赞成 {settled.approveCount} · 反对{' '}
          {settled.rejectCount} · 弃权 {settled.abstainCount}
        </p>
      )}
      {!settled.automatic && settled.ballots !== null && (
        <section className="avalon-vote-details">
          <PlacedHeading className="avalon-vote-section-title">投票明细</PlacedHeading>
          <ul className="avalon-result-list">
            {orderedSeats.map((seatView) => {
              const ballot = settled.ballots?.[seatView.seat];
              return (
                <li
                  key={seatView.seat}
                  className="avalon-result-row"
                  data-ballot={ballot ?? 'abstain'}
                  data-testid={TESTIDS.avalonVoteResultRow(seatView.seat)}
                >
                  <AvalonPlayerFace source={seatSource} seat={seatView.seat} />
                  <span className="avalon-vote-seat">
                    {seatView.seat + 1}
                    <span className="visually-hidden">号</span>
                  </span>{' '}
                  <span className="avalon-vote-name">{seatView.displayName}</span>{' '}
                  <span className="avalon-vote-separator" aria-hidden="true">
                    ·
                  </span>{' '}
                  <span className="avalon-vote-ballot">
                    {ballot === undefined ? '弃权' : BALLOT_LABEL[ballot]}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </AvalonResultDialog>
  );
}
