/** Centered room dialog for sheriff election details. */
import './SheriffElection.css';

import { PanelDialog } from '@/components/PanelDialog';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import { TESTIDS } from '@/testids';

import { SheriffElectionPanel } from './SheriffElectionPanel';

/** Mounted means open. */
export function SheriffElectionDialog({
  model,
  onClose,
}: {
  readonly model: SheriffElectionPanelModel;
  readonly onClose: () => void;
}) {
  return (
    <PanelDialog
      title="警长竞选详情"
      onClose={onClose}
      testId={TESTIDS.sheriffElectionDialog}
      isContentFlush
      dismissOnEscape
      footer={null}
    >
      <SheriffElectionPanel model={model} />
    </PanelDialog>
  );
}
