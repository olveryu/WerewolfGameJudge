import {
  Faction,
  findMatchingPresetName,
  getPresetBoard,
  getRoleCard,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import type { BoardInfoSection } from '@/features/room/model/BoardInfoSection';

/** Count each role once, preserving its first position in the template. */
export function countRoles(roles: readonly RoleId[]): Map<RoleId, number> {
  const counts = new Map<RoleId, number>();
  for (const role of roles) counts.set(role, (counts.get(role) ?? 0) + 1);
  return counts;
}

/** The same public composition for board selection, nominations and room details. */
export function createWerewolfBoardInfoSections(roles: readonly RoleId[]) {
  const groups: Record<Faction, { roleId: RoleId; displayName: string; count: number }[]> = {
    [Faction.Wolf]: [],
    [Faction.God]: [],
    [Faction.Villager]: [],
    [Faction.Special]: [],
  };
  const preset = findMatchingPresetName(roles);
  const displayRoles = preset === null ? roles : getPresetBoard(preset).roles;
  for (const [roleId, count] of countRoles(displayRoles)) {
    const { faction, displayName } = getRoleCard(roleId);
    groups[faction].push({ roleId, displayName, count });
  }
  return [
    { title: '狼人', items: groups[Faction.Wolf], tone: 'wolf' },
    { title: '神职', items: groups[Faction.God], tone: 'god' },
    { title: '村民', items: groups[Faction.Villager], tone: 'villager' },
    { title: '特殊', items: groups[Faction.Special], tone: 'third' },
  ] as const satisfies readonly BoardInfoSection[];
}
