/**
 * 警长投票弹窗：「选择投票 / 修改投票」打开，与阿瓦隆组队投票同一形态（DecisionDialog，关闭在下）。
 * 候选人与弃票是小方格，点即提交、揭晓前可改；提交中按的那格忙（保焦点）、其余格禁用
 * （docs/DESIGN.md「按键」）。顶部显示投票进度，收齐后原位显示揭晓倒计时。
 */
import './SheriffElection.css';

import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import { DecisionDialog } from '@/components/DecisionDialog';
import { useSubmitKey } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { Pressable } from '@/components/Pressable';
import { Spinner } from '@/components/Spinner';
import { useOverlayContent } from '@/components/useOverlayContent';
import { useStageDeadline } from '@/features/room/hooks/useStageDeadline';
import { createSheriffElectionPresentationFromView } from '@/games/werewolf/room/day/sheriffElectionPresentation';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import { TESTIDS } from '@/testids';
import IconCheckmarkCircle from '~icons/ion/checkmark-circle';

import { SheriffElectionVoteProgressRow } from './SheriffElectionReadOnly';

function BallotChoice({
  targetSeat,
  isSelected,
  disabled,
  ballotKey,
  testId,
}: {
  readonly targetSeat: number | null;
  readonly isSelected: boolean;
  readonly disabled: boolean;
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
      disabled={disabled}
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
  const { remainingSeconds } = useStageDeadline({
    deadlineAt: shown.content?.deadlineAt ?? null,
    refreshIntervalMs: 100,
  });
  const expired = remainingSeconds === 0;
  if (shown.content === null) return null;
  const { view, voteKey } = shown.content;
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
        <SheriffElectionVoteProgressRow
          title="选择候选人"
          row={voteProgressRow}
          remainingSeconds={remainingSeconds}
        />
        <div className="sheriff-candidate-grid" role="radiogroup" aria-label="警长候选人">
          {view.candidateOptions.map((option) => (
            <BallotChoice
              key={option.seat}
              disabled={expired}
              targetSeat={option.seat}
              isSelected={option.isSelected}
              ballotKey={voteKey(option.seat)}
              testId={TESTIDS.sheriffCandidateButton(option.seat)}
            />
          ))}
          <BallotChoice
            targetSeat={null}
            disabled={expired}
            isSelected={view.myBallot?.kind === 'abstained'}
            ballotKey={voteKey(null)}
            testId={TESTIDS.sheriffAbstainButton}
          />
        </div>
      </div>
    </DecisionDialog>
  );
}
