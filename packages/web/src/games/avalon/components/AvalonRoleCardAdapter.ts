/**
 * 阿瓦隆 → 通用 RevealRoleData 适配器。
 *
 * 结构化介绍到 DescriptionField[] 的转换只有一份，住在共享层
 * features/room/model/roleDescriptionFields.ts，卡链与图鉴/说明页共用。
 */
import type { AvalonRoleId } from '@game-judge/game-engine/games/avalon/public';

import type { IdentityRevealDialogProps } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import type { RevealRoleData } from '@/features/room/model/RevealRoleData';
import { toRoleDescriptionFields } from '@/features/room/model/roleDescriptionFields';

import { getRevealArt, getRevealCardPortrait } from '../assets/revealArt';
import { getRolePortrait } from '../assets/roleAvatars';
import { getAvalonRoleMeta } from '../model/avalonRoleMeta';

/** 将阿瓦隆角色转换为通用揭示数据。 */
export function toRevealRoleData(roleId: AvalonRoleId): RevealRoleData {
  const meta = getAvalonRoleMeta(roleId);
  return {
    id: roleId,
    name: meta.displayName,
    // 坏人 → wolf（红），好人 → god（蓝）
    alignment: meta.isEvil ? 'wolf' : 'god',
    portrait: getRolePortrait(roleId),
    description: toRoleDescriptionFields(meta.description),
    factionName: meta.factionName,
  };
}

/** The owner's own card in the identity reveal: its sections, line art, scene and faction row. */
export function toAvalonIdentityReveal(
  roleId: AvalonRoleId,
): Pick<IdentityRevealDialogProps, 'role' | 'art' | 'face'> {
  const meta = getAvalonRoleMeta(roleId);
  const description = toRoleDescriptionFields(meta.description);
  if (description.length === 0) {
    throw new Error(`[FAIL-FAST] Avalon role ${roleId} has no card sections`);
  }
  return {
    role: { name: toRevealRoleData(roleId).name, description },
    art: getRevealArt(roleId),
    face: {
      kind: 'role',
      portrait: getRevealCardPortrait(roleId),
      details: [{ label: '阵营', value: meta.factionName, valueTestId: null }],
      news: null,
    },
  };
}
