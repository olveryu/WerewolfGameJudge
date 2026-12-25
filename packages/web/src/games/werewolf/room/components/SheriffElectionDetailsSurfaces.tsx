/**
 * Sheriff election details (a look: a bottom sheet on a phone) and the settled result (a public
 * announcement: a centered card everyone at the table sees).
 */
import './SheriffElection.css';

import { DecisionDialog } from '@/components/DecisionDialog';
import { InfoSheet } from '@/components/InfoSheet';
import { useOverlayContent } from '@/components/useOverlayContent';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import { TESTIDS } from '@/testids';

import { SheriffElectionPanel } from './SheriffElectionPanel';

/** Always rendered: open while there is a model, and it leaves showing the election it showed. */
export function SheriffElectionDialog({
  model,
  onClose,
}: {
  readonly model: SheriffElectionPanelModel | null;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(model);
  if (shown.content === null) return null;
  return (
    <InfoSheet
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      title="警长竞选详情"
      onClose={onClose}
      header={{
        description: null,
        closeLabel: '关闭详情',
        closeTestId: TESTIDS.roomDialogCloseButton,
      }}
      testId={TESTIDS.sheriffElectionDialog}
      isContentFlush
    >
      <SheriffElectionPanel model={shown.content} />
    </InfoSheet>
  );
}

/**
 * The settled election, open while the election sits in its result phase; it leaves showing the
 * result it showed when the room moves on.
 */
export function SheriffElectionResultDialog({
  model,
  remainingSeconds,
}: {
  readonly model: SheriffElectionPanelModel | null;
  readonly remainingSeconds: number | null;
}) {
  const shown = useOverlayContent(model);
  if (shown.content === null) return null;
  const { finalResult, phaseDescription } = shown.content.view;
  return (
    <DecisionDialog
      logName="SheriffResultDialog"
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      onClose={null}
      title="警长竞选结果"
      density={finalResult === null ? 'regular' : 'compact'}
      subtitle={finalResult === null ? phaseDescription : undefined}
      subtitleTone="lead"
      testId={TESTIDS.sheriffResultDialog}
      actions={{
        kind: 'auto',
        reason: 'The result advances to the next stage on its countdown.',
      }}
    >
      <SheriffElectionPanel model={shown.content} />
      <p className="sheriff-result-countdown">
        {remainingSeconds === null || remainingSeconds === 0
          ? '等待进入下一阶段…'
          : `${remainingSeconds} 秒后继续`}
      </p>
    </DecisionDialog>
  );
}
