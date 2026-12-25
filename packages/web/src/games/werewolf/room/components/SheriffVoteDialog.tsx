/**
 * 警长投票弹窗：「选择投票 / 修改投票」打开，与阿瓦隆组队投票同一形态（DecisionDialog，关闭在下）。
 * 候选人与弃票是小方格，点即提交、揭晓前可改；提交中按的那格忙（保焦点）、其余格禁用
 * （docs/DESIGN.md「按键」）。进度在房间顶部，收齐后以揭晓倒计时替换选人提示。
 */
import './SheriffElection.css';

import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import ballot from '@/assets/journal/ballot.webp';
import { ActionArt } from '@/components/ActionArt';
import { DecisionDialog } from '@/components/DecisionDialog';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { useSubmitKey } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { Pressable } from '@/components/Pressable';
import { PlacedHeading } from '@/components/SectionHeading';
import { Spinner } from '@/components/Spinner';
import { useOverlayContent } from '@/components/useOverlayContent';
import { PublicSeatFace } from '@/features/room/components/PublicSeatFace';
import { SettlementTime } from '@/features/room/components/StageSettleCountdown';
import { useStageDeadline } from '@/features/room/hooks/useStageDeadline';
import { publicSeatPortrait } from '@/features/room/model/RoomBoardStatus';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { createSheriffElectionPresentationFromView } from '@/games/werewolf/room/day/sheriffElectionPresentation';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import { TESTIDS } from '@/testids';

function BallotChoice({
  source,
  targetSeat,
  isSelected,
  disabled,
  ballotKey,
  testId,
}: {
  readonly targetSeat: number | null;
  readonly source?: RoomSeatDataSource;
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
        {targetSeat === null && <InkWash src={ballot} className="sheriff-ballot-face" />}
        {source && targetSeat !== null && (
          <span className="sheriff-ballot-face" aria-hidden>
            <PublicSeatFace player={publicSeatPortrait(source, targetSeat)} />
          </span>
        )}
        <span className="sheriff-ballot-indicator">
          {isLoading ? <Spinner inKey /> : isSelected ? <InkIcon name="check" /> : null}
        </span>
        {label}
      </span>
    </Pressable>
  );
}

/** Always rendered: open while there is a model, and it leaves showing the ballot it showed. */
export function SheriffVoteDialog({
  source,
  model,
  onClose,
}: {
  /** The election while the viewer may vote and the dialog is open; null closes it. */
  readonly model: SheriffElectionPanelModel | null;
  readonly source?: RoomSeatDataSource;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(model && { ...model, source });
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
        <div className="sheriff-vote-status">
          {remainingSeconds === null ? (
            <PlacedHeading className="sheriff-section-title">
              <ActionArt name="ballot" />
              选择候选人
            </PlacedHeading>
          ) : (
            <SettlementTime seconds={remainingSeconds} verb="揭晓" />
          )}
        </div>
        <div className="sheriff-candidate-grid" role="radiogroup" aria-label="警长候选人">
          {view.candidateOptions.map((option) => (
            <BallotChoice
              key={option.seat}
              source={shown.content?.source}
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
