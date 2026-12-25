import type { ReactNode } from 'react';

import { PanelDialog } from '@/components/PanelDialog';
import { useOverlayContent } from '@/components/useOverlayContent';
import { formatRoomGameTitle } from '@/features/room/model/RoomGameSetting';

export type RoomInformation = 'guide' | 'configuration' | null;

/**
 * Displays the room's guide or configuration using the shared dialog behavior; the closing panel
 * keeps what it showed while its exit plays, and switching between the two swaps the content.
 */
export function RoomInformationDialog({
  information,
  gameTitle,
  playerCount,
  guide,
  configuration,
  onClose,
}: {
  readonly information: RoomInformation;
  readonly gameTitle: string;
  /** Null for a tool without a configured table size. */
  readonly playerCount: number | null;
  readonly guide: ReactNode;
  readonly configuration: ReactNode;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(information);
  if (shown.content === null) return null;
  const isGuide = shown.content === 'guide';
  return (
    <PanelDialog
      height={isGuide ? 'expandable' : 'fit'}
      pageTitle={isGuide}
      unsavedChanges={null}
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      title={isGuide ? `${gameTitle}玩法` : '本局配置'}
      subtitle={
        !isGuide && playerCount !== null ? formatRoomGameTitle(gameTitle, playerCount) : undefined
      }
      onClose={onClose}
      footer={null}
    >
      {isGuide ? guide : <div className="ink-card">{configuration}</div>}
    </PanelDialog>
  );
}
