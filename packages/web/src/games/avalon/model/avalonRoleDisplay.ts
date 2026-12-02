/**
 * 阿瓦隆阵营文案；纯展示数据，不含逻辑。角色名唯一来源在引擎 `getAvalonRoleDisplayName`。
 */

import { type AvalonRoleId, isAvalonEvilRole } from '@game-judge/game-engine/games/avalon/public';

/** 阵营中文名：好人 / 坏人。 */
export function getAvalonFactionDisplayName(role: AvalonRoleId): string {
  return isAvalonEvilRole(role) ? '坏人' : '好人';
}

/** 湖仙查验结果的阵营中文名：好 / 坏。 */
export function getAvalonCheckedFactionDisplayName(faction: 'good' | 'evil'): string {
  return faction === 'good' ? '好' : '坏';
}
