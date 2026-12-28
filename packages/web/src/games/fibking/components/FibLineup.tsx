import { type FibConfig, isValidFibConfig } from '@game-judge/game-engine/games/fibking/public';

import { ConfigLineup } from '@/features/room/config/ConfigLineup';

import { toFibRoleIntro } from '../room/components/FibRoleCardAdapter';
import { createFibBoardInfoSections } from '../room/fibRoomAdapter';

/** Only the public composition, taken from the same board as the lobby. */
export function FibLineup({ config }: { readonly config: FibConfig }) {
  if (!isValidFibConfig(config)) return null;
  const [lineup] = createFibBoardInfoSections(config.numberOfPlayers);
  const roles = lineup.items.map((role) => ({
    intro: toFibRoleIntro(role.roleId),
    count: role.count,
  }));
  return <ConfigLineup title="本局身份" roles={roles} />;
}
