/**
 * 阿瓦隆 → 共享身份卡（本人开牌与角色介绍）适配器。
 *
 * 结构化介绍到 DescriptionField[] 的转换只有一份，住在共享层
 * features/room/model/roleDescriptionFields.ts，卡链与图鉴/说明页共用。
 */
import type { AvalonRoleId } from '@game-judge/game-engine/games/avalon/public';

import type { RolePortraitImage } from '@/components/RolePortrait';
import type {
  IdentityRevealContent,
  IdentityRevealRole,
  PortraitIntroContent,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { toRoleDescriptionFields } from '@/features/room/model/roleDescriptionFields';

import { getRevealArt, getRevealCardPortrait } from '../assets/revealArt';
import { getRolePortrait } from '../assets/roleAvatars';
import { getAvalonRoleMeta } from '../model/avalonRoleMeta';

function toCardRole(roleId: AvalonRoleId): IdentityRevealRole {
  const meta = getAvalonRoleMeta(roleId);
  const description = toRoleDescriptionFields(meta.description);
  if (description.length === 0) {
    throw new Error(`[FAIL-FAST] Avalon role ${roleId} has no card sections`);
  }
  return { name: meta.displayName, description };
}

/**
 * The card face: the 1024px card portrait on the dealt card, the 512px one on an introduction
 * (the reveal card alone ships the large set).
 */
function toCardFace(
  roleId: AvalonRoleId,
  portrait: RolePortraitImage,
): PortraitIntroContent['face'] {
  return {
    kind: 'role',
    portrait,
    details: [
      {
        kind: 'text',
        label: '阵营',
        value: getAvalonRoleMeta(roleId).factionName,
        valueTestId: null,
        emphasis: 'plain',
      },
    ],
    news: null,
  };
}

/** The owner's own card in the identity reveal: its sections, line art, scene and faction row. */
export function toAvalonIdentityReveal(roleId: AvalonRoleId): IdentityRevealContent {
  return {
    role: toCardRole(roleId),
    art: getRevealArt(roleId),
    face: toCardFace(roleId, getRevealCardPortrait(roleId)),
  };
}

/** A role's introduction (the board preview): the same card, in its side's scene. */
export function toAvalonRoleIntro(roleId: AvalonRoleId): PortraitIntroContent {
  return {
    role: toCardRole(roleId),
    background: getRevealArt(roleId).background,
    face: toCardFace(roleId, getRolePortrait(roleId)),
  };
}
