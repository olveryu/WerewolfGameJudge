import type { ReactNode } from 'react';

import { PanelDialog } from '@/components/PanelDialog';
import { useOverlayContent } from '@/components/useOverlayContent';

export type RoomInformation = 'guide' | 'configuration' | null;

/**
 * Displays the room's guide or configuration using the shared dialog behavior; the closing panel
 * keeps what it showed while its exit plays, and switching between the two swaps the content.
 */
export function RoomInformationDialog({
  information,
  guideTitle,
  guide,
  configuration,
  onClose,
}: {
  readonly information: RoomInformation;
  readonly guideTitle: string;
  readonly guide: ReactNode;
  readonly configuration: ReactNode;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(information);
  if (shown.content === null) return null;
  const isGuide = shown.content === 'guide';
  return (
    <PanelDialog
      height="expandable"
      unsavedChanges={null}
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      title={isGuide ? guideTitle : '本局配置'}
      onClose={onClose}
      footer={null}
    >
      {isGuide ? guide : configuration}
    </PanelDialog>
  );
}
