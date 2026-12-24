import {
  getSecrethitlerRoleCounts,
  isValidSecrethitlerConfig,
  SECRETHITLER_ROLES,
  type SecrethitlerConfig,
} from '@game-judge/game-engine/games/secrethitler/public';

import { ConfigLineup } from '@/features/room/config/ConfigLineup';

import { PolicyPreview } from './PolicyPreview';
import { toSecrethitlerRoleIntro } from './SecrethitlerRoleCardAdapter';

/** Preview the public role distribution for the chosen player count. */
export function SecrethitlerLineup({ config }: { readonly config: SecrethitlerConfig }) {
  if (!isValidSecrethitlerConfig(config)) return null;
  const counts = getSecrethitlerRoleCounts(config.numberOfPlayers);
  return (
    <ConfigLineup
      title="本局身份"
      roles={SECRETHITLER_ROLES.map((role) => ({
        intro: toSecrethitlerRoleIntro(role),
        count: counts[role],
      }))}
    >
      <PolicyPreview playerCount={config.numberOfPlayers} />
    </ConfigLineup>
  );
}
