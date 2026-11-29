/**
 * BoardStrategyModal — one board's strategy in the large panel; hidden when boardName is null.
 * The one strategy surface: the room screen, the board picker and the encyclopedia all open it.
 */
import { PanelDialog } from '@/components/PanelDialog';

import { BoardStrategyContent } from './BoardStrategyContent';

export function BoardStrategyModal({
  boardName,
  onClose,
}: {
  readonly boardName: string | null;
  readonly onClose: () => void;
}) {
  if (boardName === null) return null;
  return (
    <PanelDialog
      title={`${boardName} · 攻略`}
      onClose={onClose}
      closeLabel="关闭攻略"
      dismissOnEscape
      footer={null}
    >
      <BoardStrategyContent boardName={boardName} />
    </PanelDialog>
  );
}
