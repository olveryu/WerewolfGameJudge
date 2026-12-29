import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { ReactNode } from 'react';

import { InkWash } from '@/components/InkWash';
import { PlacedHeading } from '@/components/SectionHeading';
import { gameGuideCover } from '@/features/navigation/model/gameBoxArt';
import type { RoomGameSetting } from '@/features/room/model/RoomGameSetting';

import { RoomGameSummary } from './RoomGameSummary';

/** The illustration shares the remaining width with the prompt, never with the bookmark. */
export function RoomBanner({
  children,
  gameType,
  ink,
  art,
}: {
  readonly children: ReactNode;
  readonly gameType: GameType;
  readonly ink?: boolean;
  readonly art?: ReactNode;
}) {
  return (
    <div className="room-board-status" data-lobby={ink ? 'ink' : 'paper'}>
      {children}
      {art ?? <InkWash className="room-lobby-art" src={gameGuideCover(gameType)} />}
    </div>
  );
}

export interface RoomWorkspaceConfiguration {
  readonly gameType: GameType;
  readonly title: string;
  readonly playerCount: number;
  readonly settings: readonly RoomGameSetting[];
}

/** Workspace results and relay playback keep their own scrolling body and controls. */
export function RoomWorkspaceBanner({
  gameType,
  children,
  ...summary
}: RoomWorkspaceConfiguration & {
  readonly children?: ReactNode;
}) {
  return (
    <div className="room-workspace-banner">
      <RoomBanner gameType={gameType}>
        {children ?? (
          <div className="room-banner-copy">
            <span>{summary.title}</span>
            <PlacedHeading>本局结束</PlacedHeading>
          </div>
        )}
      </RoomBanner>
      <RoomGameSummary {...summary} collapsed />
    </div>
  );
}
