/**
 * 狼人杀角色卡牌适配器：将狼人杀专属的 RoleId 转为通用的 RevealRoleData。
 *
 * 处理狼人杀特有逻辑：
 * - displayAs 伪装（翻牌时显示伪装身份）
 * - 预言家编号（双预言家共存时显示"1号预言家"）
 * - 阵营映射（Faction → RevealAlignment）
 * - 立绘资源
 */
import {
  Faction,
  getRoleCard,
  getRoleDisplayName,
  getRoleStructuredDescription,
  getWerewolfShownRoleId,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import type { IdentityRevealDialogProps } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import type {
  DescriptionField,
  RevealAlignment,
  RevealRoleData,
} from '@/features/room/model/RevealRoleData';
import { toRoleDescriptionFields } from '@/features/room/model/roleDescriptionFields';
import { getRevealArt } from '@/games/werewolf/assets/revealArt';
import { getRolePortrait } from '@/games/werewolf/assets/roleAvatars';
import { getFactionName } from '@/games/werewolf/components/roleDisplayUtils';

/** 阵营映射：按 faction 直接映射（隐狼 faction=Wolf，显示狼红色）。 */
function getAlignment(roleId: RoleId): RevealAlignment {
  switch (getRoleCard(roleId).faction) {
    case Faction.Wolf:
      return 'wolf';
    case Faction.God:
      return 'god';
    case Faction.Special:
      return 'third';
    case Faction.Villager:
      return 'villager';
  }
}

interface ToRevealRoleDataOptions {
  /**
   * 为 true 时显示真实身份（跳过 displayAs 伪装）。
   * 法官视角的技能预览用。缺省 false。
   */
  readonly showRealIdentity?: boolean;
  /**
   * 双预言家编号（1 或 2），角色名显示为"X号预言家"。
   * 仅预言家+镜预言家共存时使用。
   */
  readonly seerLabel?: number;
}

type WerewolfRevealRoleData = RevealRoleData & {
  readonly id: RoleId;
  readonly displayId: RoleId;
};

/** 把狼人杀角色的结构化介绍转成共享 DescriptionField[]（卡链与图鉴共用共享层那一份字段表）。 */
export function toWerewolfDescriptionFields(roleId: RoleId): readonly DescriptionField[] {
  return toRoleDescriptionFields(getRoleStructuredDescription(roleId));
}

/** 将狼人杀 RoleId 转为通用 RevealRoleData。 */
export function toRevealRoleData(
  roleId: RoleId,
  opts?: ToRevealRoleDataOptions,
): WerewolfRevealRoleData {
  const showRealIdentity = opts?.showRealIdentity ?? false;
  // displayAs 伪装：翻牌时玩家看到伪装身份，法官视角看真实身份
  const displayId = showRealIdentity ? roleId : getWerewolfShownRoleId(roleId);

  const name =
    opts?.seerLabel !== undefined ? `${opts.seerLabel}号预言家` : getRoleDisplayName(displayId);

  const fields = toWerewolfDescriptionFields(displayId);

  return {
    id: roleId,
    displayId,
    name,
    alignment: getAlignment(displayId),
    portrait: getRolePortrait(displayId),
    description: fields.length > 0 ? fields : undefined,
    factionName: getFactionName(displayId),
  };
}

/**
 * The owner's own card in the identity reveal: the shown identity (a disguise reveals as the role
 * it is shown as), its line art and scene, and the faction row.
 */
export function toWerewolfIdentityReveal(
  roleId: RoleId,
  seerLabel: number | undefined,
): Pick<IdentityRevealDialogProps, 'role' | 'art' | 'face'> {
  const data = toRevealRoleData(roleId, { seerLabel });
  const description = toWerewolfDescriptionFields(data.displayId);
  if (description.length === 0) {
    throw new Error(`[FAIL-FAST] werewolf role ${data.displayId} has no card sections`);
  }
  return {
    role: { name: data.name, description },
    art: getRevealArt(data.displayId),
    face: {
      kind: 'role',
      portrait: getRolePortrait(data.displayId),
      details: [{ label: '阵营', value: getFactionName(data.displayId), valueTestId: null }],
    },
  };
}
