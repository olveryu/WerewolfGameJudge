/** Pictionary lobby summary above the shared seat board. */

import type { PictionaryConfig } from '@game-judge/game-engine/games/pictionary/public';

import { RoomGameSummary } from '@/features/room/components/RoomGameSummary';
import { createRelaySettings } from '@/features/room/model/RoomGameSetting';

/** Renders the complete public relay configuration. */
export function PictionaryRoomSummary({ config }: { readonly config: PictionaryConfig }) {
  return (
    <RoomGameSummary
      title="画画接龙"
      playerCount={config.numberOfPlayers}
      settings={createPictionaryRoomSummarySettings(config)}
    />
  );
}

/** Public settings shared by the lobby and match configuration dialog. */
export function createPictionaryRoomSummarySettings(config: PictionaryConfig) {
  return createRelaySettings(config, {
    free: '玩家出题',
    transition: '每棒间隔',
    gallery: '揭晓停留',
  });
}
