/**
 * BoardStrategyModal — one board's strategy in the large panel; open while boardName is set, and
 * it leaves showing the board it showed.
 * The one strategy surface: the room screen, the board picker and the encyclopedia all open it.
 */
import type { PresetName } from '@game-judge/game-engine/games/werewolf/public';

import { PanelDialog } from '@/components/PanelDialog';
import { useOverlayContent } from '@/components/useOverlayContent';

import { BoardStrategyContent } from './BoardStrategyContent';

export function BoardStrategyModal({
  boardName,
  onClose,
}: {
  readonly boardName: PresetName | null;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(boardName);
  if (shown.content === null) return null;
  return (
    <PanelDialog
      height={{ kind: 'expandable' }}
      open={shown.open}
      title={`${shown.content} · 攻略`}
      onClose={onClose}
      onExitComplete={shown.onExitComplete}
      closeLabel="关闭攻略"
      footer={null}
    >
      <BoardStrategyContent boardName={shown.content} />
    </PanelDialog>
  );
}
