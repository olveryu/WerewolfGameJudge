/**
 * 阿瓦隆任务出牌弹窗：队员未出牌前不能关闭，出牌须确认。
 * 全员出完后显示揭晓倒计时（引擎武装的 deadlineAt）。
 * 出牌内容秘密：弹窗只显示自己的选择。
 */
import './AvalonStageModal.css';

import { type AvalonPlay, type AvalonViewModel } from '@game-judge/game-engine/games/avalon/public';

import { ChoiceCard } from '@/components/ChoiceCard';
import { DecisionDialog } from '@/components/DecisionDialog';
import type { KeyPress } from '@/components/keyPress';
import { useOverlayContent } from '@/components/useOverlayContent';
import { PendingSeatsRow } from '@/features/room/components/PendingSeatsRow';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import { confirmAction } from '@/features/room/confirm';
import { formatSettleCountdown } from '@/features/room/model/formatCountdown';
import { TESTIDS } from '@/testids';

import { avalonVoteFailImage, avalonVoteSuccessImage } from '../../assets/avalonVoteImages';
import { formatAvalonSeatName } from '../../model/avalonSeatName';
import { formatAvalonRoundLabel, resolveQuestInstruction } from '../policy/avalonInteractionPolicy';

const PLAY_COPY: Readonly<Record<AvalonPlay, string>> = {
  success: '成功',
  fail: '失败',
};

/**
 * 出牌弹窗：秘密点选/改牌，先确认再出。每张卡与重新推进键都是房间命令键（commandKeyPress）：
 * 卡的状态读它自己的出牌命令，确认框的「确定」才发出命令。
 */
export function AvalonQuestModal({
  viewModel,
  remainingSeconds,
  isOverdue,
  isHost,
  playKey,
  retryKey,
  onClose,
}: {
  /** The room while the dialog is open; null closes it (the last one stays while it exits). */
  readonly viewModel: AvalonViewModel | null;
  readonly remainingSeconds: number | null;
  readonly isOverdue: boolean;
  readonly isHost: boolean;
  /** The key that plays `play`; its press runs once the confirmation is accepted. */
  readonly playKey: (play: AvalonPlay) => KeyPress;
  /** The host's overdue-settle retry key. */
  readonly retryKey: KeyPress;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(viewModel);
  if (shown.content === null) return null;
  const view = shown.content;
  const instruction = resolveQuestInstruction(view);
  const teamSeats = view.teamSeats ?? [];
  const card = (play: AvalonPlay) => {
    const key = playKey(play);
    return {
      loading: key.loading,
      disabled: key.disabled,
      onClick: () => confirmAction({ label: `打出${PLAY_COPY[play]}`, onConfirm: key.onClick }),
    };
  };
  return (
    <DecisionDialog
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      onClose={onClose}
      title={`${formatAvalonRoundLabel(view.questResults.length + 1)} · 任务执行`}
      testId={TESTIDS.avalonQuestModal}
      requireConfirmation={instruction.isTeamMember && instruction.myPlay === null}
      actions={
        instruction.myPlay === null
          ? { kind: 'auto', reason: 'Members answer with the cards; the quest settles on its own.' }
          : {
              kind: 'keys',
              keys: {
                kind: 'dismiss',
                size: 'lg',
                dismiss: {
                  label: '关闭',
                  onPress: onClose,
                  'data-testid': TESTIDS.avalonQuestClose,
                },
              },
            }
      }
    >
      <div className="avalon-stage-team">
        <span className="avalon-stage-team-title">本轮队员</span>
        {teamSeats.map((seat) => (
          <span key={seat} className="avalon-stage-team-member">
            {formatAvalonSeatName(view, seat)}
          </span>
        ))}
      </div>
      {remainingSeconds !== null && remainingSeconds > 0 && (
        <p className="avalon-stage-countdown" data-testid={TESTIDS.avalonQuestCountdown}>
          {formatSettleCountdown(remainingSeconds, '出牌')}
        </p>
      )}
      {view.pendingPlaySeats !== null && view.pendingPlaySeats.length > 0 && (
        <PendingSeatsRow
          label="未出牌"
          seats={view.pendingPlaySeats}
          testId={TESTIDS.avalonQuestPendingSeats}
        />
      )}
      <StageSettleRescue
        remainingSeconds={remainingSeconds}
        isOverdue={isOverdue}
        isHost={isHost}
        retryKey={retryKey}
        waitingLabel="等待推进…"
      />
      {instruction.isTeamMember && (
        <div className="choice-row">
          {instruction.availableCards.includes('success') && (
            <ChoiceCard
              label="成功"
              imageSrc={avalonVoteSuccessImage}
              isSelected={instruction.myPlay === 'success'}
              {...card('success')}
              testId={TESTIDS.avalonQuestSuccess}
            />
          )}
          {instruction.availableCards.includes('fail') && (
            <ChoiceCard
              label="失败"
              imageSrc={avalonVoteFailImage}
              isSelected={instruction.myPlay === 'fail'}
              {...card('fail')}
              testId={TESTIDS.avalonQuestFail}
            />
          )}
        </div>
      )}
      <p className="avalon-stage-hint">
        {instruction.isTeamMember && instruction.myPlay !== null
          ? `已出牌（${PLAY_COPY[instruction.myPlay]}），揭晓前可改牌；出了什么牌不公开。`
          : instruction.isTeamMember
            ? '秘密出牌：点选一张卡，出了什么牌不公开。'
            : '等待队员出牌…'}
      </p>
    </DecisionDialog>
  );
}
