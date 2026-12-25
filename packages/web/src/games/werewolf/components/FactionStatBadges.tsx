import './faction.css';

import type { RoleId } from '@game-judge/game-engine/games/werewolf/public';

import { computeFactionStats } from '@/games/werewolf/screens/ConfigScreen/configHelpers';

/** The "狼N 神N 民N 特N" badge row; the third-party badge only when the board has one. */
export function FactionStatBadges({ roles }: { readonly roles: readonly RoleId[] }) {
  const stats = computeFactionStats(roles);
  return (
    <span className="faction-stat-row">
      <span className="faction-stat-badge" data-faction="wolf">
        狼{stats.wolfCount}
      </span>
      <span className="faction-stat-badge" data-faction="god">
        神{stats.godCount}
      </span>
      <span className="faction-stat-badge" data-faction="villager">
        民{stats.villagerCount}
      </span>
      {stats.thirdCount > 0 && (
        <span className="faction-stat-badge" data-faction="third">
          特{stats.thirdCount}
        </span>
      )}
    </span>
  );
}
