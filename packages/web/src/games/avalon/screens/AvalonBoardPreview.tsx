import {
  AVALON_BOARDS,
  type AvalonConfig,
  type AvalonRoleId,
  isAvalonPlayerCount,
} from '@game-judge/game-engine/games/avalon/public';

import { ConfigLineup } from '@/features/room/config/ConfigLineup';

import { AvalonQuestPlan } from '../components/AvalonQuestPlan';
import { toAvalonRoleIntro } from '../components/AvalonRoleCardAdapter';

/** Renders nothing while the typed count is outside the supported boards (inline issue covers it). */
export function AvalonBoardPreview({ config }: { readonly config: AvalonConfig }) {
  const playerCount: number = config.numberOfPlayers;
  if (!isAvalonPlayerCount(playerCount)) return null;
  const roles: readonly AvalonRoleId[] = AVALON_BOARDS[playerCount];
  return (
    <ConfigLineup
      title={`本局板子（${playerCount} 人）`}
      roles={roles.map((role) => ({ intro: toAvalonRoleIntro(role) }))}
    >
      <AvalonQuestPlan playerCount={playerCount} />
    </ConfigLineup>
  );
}
