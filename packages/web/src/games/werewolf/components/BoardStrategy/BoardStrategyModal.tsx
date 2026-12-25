/**
 * BoardStrategyModal — one board's strategy, open while boardName is set; it leaves showing the
 * board it showed. The one strategy surface: the room screen opens it as a panel, and the board
 * picker and the encyclopedia open it as a panel on their pages and as a step pushed over the
 * panel they render in (the room settings' board picker, the room's「狼人杀玩法」).
 */
import type { PresetName } from '@game-judge/game-engine/games/werewolf/public';
import { useState } from 'react';

import { PanelOrSubpage } from '@/components/PanelDialog';
import { useOverlayContent } from '@/components/useOverlayContent';
import { TESTIDS } from '@/testids';

import { BoardStrategyContent } from './BoardStrategyContent';

export function BoardStrategyModal({
  boardName,
  onClose,
}: {
  readonly boardName: PresetName | null;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(boardName);
  const [expanded, setExpanded] = useState(false);
  if (shown.content === null) return null;
  return (
    <PanelOrSubpage
      height={expanded ? 'full' : 'expandable'}
      unsavedChanges={null}
      open={shown.open}
      title={`${shown.content} · 攻略`}
      onClose={onClose}
      onExitComplete={() => {
        setExpanded(false);
        shown.onExitComplete();
      }}
      closeLabel="关闭攻略"
      testId={TESTIDS.boardStrategyPanel}
      footer={null}
    >
      <BoardStrategyContent boardName={shown.content} onExpand={() => setExpanded(true)} />
    </PanelOrSubpage>
  );
}
