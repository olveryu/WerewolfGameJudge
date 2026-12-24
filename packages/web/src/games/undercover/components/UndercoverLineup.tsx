import {
  getUndercoverRoleCounts,
  isValidUndercoverConfig,
  UNDERCOVER_ROLES,
  type UndercoverConfig,
} from '@game-judge/game-engine/games/undercover/public';

import { ConfigLineup } from '@/features/room/config/ConfigLineup';

import { toUndercoverRoleIntro } from '../room/components/UndercoverRoleCardAdapter';

/** Show only roles in play, including the blank card when enabled. */
export function UndercoverLineup({ config }: { readonly config: UndercoverConfig }) {
  if (!isValidUndercoverConfig(config)) return null;
  const counts = getUndercoverRoleCounts(config.numberOfPlayers, config.hasBlank);
  return (
    <ConfigLineup
      title="本局身份"
      roles={UNDERCOVER_ROLES.filter((role) => counts[role] > 0).map((role) => ({
        intro: toUndercoverRoleIntro(role),
        count: counts[role],
      }))}
    />
  );
}
