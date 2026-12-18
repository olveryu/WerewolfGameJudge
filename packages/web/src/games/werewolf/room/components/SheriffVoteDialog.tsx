/**
 * 警长投票弹窗：「选择投票 / 修改投票」打开，与阿瓦隆组队投票同一形态（DecisionDialog，关闭在下）。
 * 候选人与弃票是小方格，点即提交、揭晓前可改；提交中按的那格忙（保焦点）、其余格禁用
 * （docs/DESIGN.md「按键」）。未投票名单在弹窗里；全员投完后的结算倒计时紧挨候选格（共享
 * `StageSettleCountdownAt`），顶部状态条只留进度。提交失败由 `useSheriffElection` 的命令提交统一提示与记日志。
 */
import './SheriffElection.css';

import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import { DecisionDialog } from '@/components/DecisionDialog';
import { useSubmitKey } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { Pressable } from '@/components/Pressable';
import { Spinner } from '@/components/Spinner';
import { useOverlayContent } from '@/components/useOverlayContent';
import { StageSettleCountdownAt } from '@/features/room/components/StageSettleCountdown';
import { createSheriffElectionPresentationFromView } from '@/games/werewolf/room/day/sheriffElectionPresentation';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import { TESTIDS } from '@/testids';
import IconCheckmarkCircle from '~icons/ion/checkmark-circle';

import { SheriffElectionVoteProgressRow } from './SheriffElectionReadOnly';

function BallotChoice({
  targetSeat,
  isSelected,
  ballotKey,
  testId,
}: {
  readonly targetSeat: number | null;
  readonly isSelected: boolean;
  readonly ballotKey: SubmitKey;
  readonly testId: string;
}) {
  // The pressed square's spinner (main's ballot look) follows the room group's look for it.
  const isLoading = useSubmitKey(ballotKey)?.look.busy === true;
  const label = targetSeat === null ? '弃票' : formatSeat(targetSeat);
  return (
    <Pressable
      pressFeedback="face"
      role="radio"
      aria-checked={isSelected}
      aria-label={targetSeat === null ? '弃票' : `投给${label}`}
      submit={ballotKey}
      data-testid={testId}
    >
      <span className="sheriff-ballot-choice">
        <span className="sheriff-ballot-indicator">
          {isLoading ? <Spinner inKey /> : isSelected ? <IconCheckmarkCircle aria-hidden /> : null}
        </span>
        {label}
      </span>
    </Pressable>
  );
}

/** Always rendered: open while there is a model, and it leaves showing the ballot it showed. */
export function SheriffVoteDialog({
  model,
  onClose,
}: {
  /** The election while the viewer may vote and the dialog is open; null closes it. */
  readonly model: SheriffElectionPanelModel | null;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(model);
  if (shown.content === null) return null;
  const { view, voteKey, settleCountdown } = shown.content;
  const voteProgressRow = createSheriffElectionPresentationFromView(view).rows.find(
    (row) => row.kind === 'voteProgress',
  );
  if (voteProgressRow === undefined) {
    throw new Error(`[FAIL-FAST] Sheriff vote dialog opened in ${view.phase} without a tally`);
  }
  return (
    <DecisionDialog
      logName="SheriffVoteDialog"
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      onClose={onClose}
      title={view.phaseTitle}
      testId={TESTIDS.sheriffVoteDialog}
      actions={{
        kind: 'keys',
        keys: {
          kind: 'dismiss',
          size: 'lg',
          dismiss: { label: '关闭', onPress: onClose, 'data-testid': TESTIDS.sheriffVoteClose },
        },
      }}
    >
      <div className="sheriff-candidates">
        <SheriffElectionVoteProgressRow title="选择候选人" row={voteProgressRow} />
        <div className="sheriff-candidate-grid" role="radiogroup" aria-label="警长候选人">
          {view.candidateOptions.map((option) => (
            <BallotChoice
              key={option.seat}
              targetSeat={option.seat}
              isSelected={option.isSelected}
              ballotKey={voteKey(option.seat)}
              testId={TESTIDS.sheriffCandidateButton(option.seat)}
            />
          ))}
          <BallotChoice
            targetSeat={null}
            isSelected={view.myBallot?.kind === 'abstained'}
            ballotKey={voteKey(null)}
            testId={TESTIDS.sheriffAbstainButton}
          />
        </div>
        {settleCountdown !== null && (
          <StageSettleCountdownAt
            countdown={settleCountdown}
            testId={TESTIDS.sheriffVoteCountdown}
          />
        )}
      </div>
    </DecisionDialog>
  );
}
