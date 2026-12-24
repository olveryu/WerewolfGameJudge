/**
 * FactionRoleList — faction stat badges + per-faction FactionChip rows
 *
 * Shared presentation component, used by the board picker (expanded card) and board nomination.
 * Receives roles array, internally calls computeFactionStats / createWerewolfBoardInfoSections,
 * renders the "狼N 神N 民N 特N" badge row + per-faction FactionChip rows.
 */
import './faction.css';
import './FactionRoleList.css';

import type { RoleId } from '@game-judge/game-engine/games/werewolf/public';

import { FactionChip } from '@/components/FactionChip';
import { createWerewolfBoardInfoSections } from '@/games/werewolf/boardRoles';
import { computeFactionStats } from '@/games/werewolf/screens/ConfigScreen/configHelpers';

interface FactionRoleListProps {
  readonly roles: readonly RoleId[];
  /** Callback when a role chip is pressed (e.g. show role detail). Omit to make chips non-interactive. */
  readonly onRolePress?: (roleId: RoleId) => void;
  /** Whether to show faction stat badges row. Default: true */
  readonly showStats?: boolean;
  readonly fill?: 'brush';
}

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

export function FactionRoleList({
  roles,
  onRolePress,
  showStats = true,
  fill,
}: FactionRoleListProps) {
  const rows = createWerewolfBoardInfoSections(roles);

  return (
    <div>
      {showStats && <FactionStatBadges roles={roles} />}
      <div className="faction-role-list" data-fill={fill}>
        {rows.map(
          (row) =>
            row.items.length > 0 && (
              <div key={row.title} className="faction-role-row" data-faction={row.tone}>
                <span className="faction-role-row-label">{row.title}</span>
                <div className="faction-role-row-chips">
                  {row.items.map((item) => (
                    <FactionChip
                      key={item.roleId}
                      label={
                        item.count > 1 ? `${item.displayName}×${item.count}` : item.displayName
                      }
                      tone={row.tone}
                      size="sm"
                      onPress={
                        onRolePress === undefined ? undefined : () => onRolePress(item.roleId)
                      }
                      fill={fill}
                    />
                  ))}
                </div>
              </div>
            ),
        )}
      </div>
    </div>
  );
}
