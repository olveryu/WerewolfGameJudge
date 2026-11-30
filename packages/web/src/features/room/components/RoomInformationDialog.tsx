import type { ReactNode } from 'react';

import { PanelDialog } from '@/components/PanelDialog';

export type RoomInformation = 'guide' | 'configuration' | null;

/** Displays the room's guide or configuration using the shared dialog behavior. */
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
  if (information === null) return null;
  const isGuide = information === 'guide';
  return (
    // Guide and configuration are two surfaces: switching mounts the other one open instead of
    // handing new content to a surface that is still playing its exit.
    <PanelDialog
      key={information}
      title={isGuide ? guideTitle : '本局配置'}
      onClose={onClose}
      dismissOnEscape
      footer={null}
    >
      {isGuide ? guide : configuration}
    </PanelDialog>
  );
}
