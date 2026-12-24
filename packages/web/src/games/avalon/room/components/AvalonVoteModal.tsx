/**
 * 阿瓦隆组队投票弹窗：轮到投票时自动弹出一次，可关（去看座位盘），
 * 阶段条有重开入口。全员投完后显示揭晓倒计时（引擎武装的 deadlineAt）。
 */
import './AvalonStageModal.css';

import {
  type AvalonBallot,
  type AvalonViewModel,
} from '@game-judge/game-engine/games/avalon/public';

import { ChoiceCard } from '@/components/ChoiceCard';
import { ChoiceDialogBody } from '@/components/ChoiceDialogBody';
import { DecisionDialog } from '@/components/DecisionDialog';
import type { SubmitKey } from '@/components/keyPress';
import { useOverlayContent } from '@/components/useOverlayContent';
import { PendingSeatsRow } from '@/features/room/components/PendingSeatsRow';
import { SettlementTime } from '@/features/room/components/StageSettleCountdown';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import { useStageDeadline } from '@/features/room/hooks/useStageDeadline';
import { TESTIDS } from '@/testids';

import { avalonVoteApproveImage, avalonVoteRejectImage } from '../../assets/avalonVoteImages';
import { formatAvalonSeatName } from '../../model/avalonSeatName';
import { formatAvalonRoundLabel, resolveVoteInstruction } from '../policy/avalonInteractionPolicy';

const BALLOT_COPY: Readonly<Record<AvalonBallot, string>> = {
  approve: '赞成',
  reject: '反对',
};

/** 投票弹窗：大卡片点选/改票；每张卡与重新推进键都是房间提交键（commandSubmitKey），在途时互锁。 */
export function AvalonVoteModal({
  viewModel,
  deadlineAt,
  isHost,
  voteKey,
  retryKey,
  onClose,
}: {
  /** The room while the dialog is open; null closes it (the last one stays while it exits). */
  readonly viewModel: AvalonViewModel | null;
  readonly deadlineAt: number | null;
  readonly isHost: boolean;
  /** The key that casts (or changes to) `vote`. */
  readonly voteKey: (vote: AvalonBallot) => SubmitKey;
  /** The host's overdue-settle retry key. */
  readonly retryKey: SubmitKey;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(viewModel);
  const { remainingSeconds, isOverdue } = useStageDeadline({
    deadlineAt: shown.content === null ? null : deadlineAt,
    refreshIntervalMs: 100,
  });
  const expired = remainingSeconds === 0;
  if (shown.content === null) return null;
  const view = shown.content;
  const instruction = resolveVoteInstruction(view);
  const proposed = view.proposedSeats ?? [];
  return (
    <DecisionDialog
      logName="AvalonVoteModal"
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      onClose={onClose}
      title={`${formatAvalonRoundLabel(view.questResults.length + 1)} · 组队投票`}
      testId={TESTIDS.avalonVoteModal}
      actions={{
        kind: 'keys',
        keys: {
          kind: 'dismiss',
          size: 'lg',
          dismiss: { label: '关闭', onPress: onClose, 'data-testid': TESTIDS.avalonVoteClose },
        },
      }}
    >
      <ChoiceDialogBody
        context={
          <>
            {remainingSeconds !== null && <SettlementTime seconds={remainingSeconds} verb="揭晓" />}
            <div className="avalon-stage-team">
              <span className="avalon-stage-team-title">
                <ActionArt name="ballot" />
                待表决的队伍
              </span>
              {proposed.map((seat) => (
                <span
                  key={seat}
                  className="avalon-stage-team-member"
                  data-testid={TESTIDS.avalonVoteTeam(seat)}
                >
                  {formatAvalonSeatName(view, seat)}
                </span>
              ))}
            </div>
            {view.pendingVoteSeats !== null && view.pendingVoteSeats.length > 0 && (
              <PendingSeatsRow
                label="未投票"
                seats={view.pendingVoteSeats}
                testId={TESTIDS.avalonVotePendingSeats}
              />
            )}
            <StageSettleRescue
              remainingSeconds={remainingSeconds}
              isOverdue={isOverdue}
              isHost={isHost}
              retryKey={retryKey}
              waitingLabel={null}
            />
          </>
        }
        answer={
          <>
            {instruction.canVote && (
              <div className="choice-row">
                <ChoiceCard
                  label="赞成"
                  imageSrc={avalonVoteApproveImage}
                  isSelected={instruction.myBallot === 'approve'}
                  submit={voteKey('approve')}
                  disabled={expired}
                  testId={TESTIDS.avalonVoteApprove}
                />
                <ChoiceCard
                  label="反对"
                  imageSrc={avalonVoteRejectImage}
                  isSelected={instruction.myBallot === 'reject'}
                  submit={voteKey('reject')}
                  disabled={expired}
                  testId={TESTIDS.avalonVoteReject}
                />
              </div>
            )}
            <p className="avalon-stage-hint">
              {instruction.myBallot !== null
                ? `已投票（${BALLOT_COPY[instruction.myBallot]}），揭晓前可点另一张改票。`
                : instruction.canVote
                  ? '请选择赞成或反对；揭晓前可改票。'
                  : '你不在座位上，无法投票。'}
            </p>
          </>
        }
      />
    </DecisionDialog>
  );
}
import { ActionArt } from '@/components/ActionArt';
