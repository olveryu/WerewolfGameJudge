/**
 * 狼人杀角色卡牌适配器：把狼人杀的 RoleId 交给共享身份卡（本人开牌与角色介绍）。
 *
 * 处理狼人杀特有逻辑：
 * - displayAs 伪装（翻牌时显示伪装身份；法官视角的介绍显示真实身份）
 * - 预言家编号（双预言家共存时显示"1号预言家"）
 * - 阵营行、立绘与卡内场景
 */
import {
  getRoleDisplayName,
  getRoleStructuredDescription,
  getWerewolfShownRoleId,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import type {
  IdentityIntroContent,
  IdentityRevealContent,
  IdentityRevealRole,
  RevealFace,
  RevealTextDetail,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';
import type { DescriptionField } from '@/features/room/model/DescriptionField';
import { toRoleDescriptionFields } from '@/features/room/model/roleDescriptionFields';
import {
  getRevealArt,
  getRevealCardPortrait,
  getRoleRevealBackground,
} from '@/games/werewolf/assets/revealArt';
import { getRolePortrait } from '@/games/werewolf/assets/roleAvatars';
import { getFactionName } from '@/games/werewolf/components/roleDisplayUtils';

/** 把狼人杀角色的结构化介绍转成共享 DescriptionField[]（卡链与图鉴共用共享层那一份字段表）。 */
export function toWerewolfDescriptionFields(roleId: RoleId): readonly DescriptionField[] {
  return toRoleDescriptionFields(getRoleStructuredDescription(roleId));
}

/** The identity the card presents: a disguise presents as the role it is shown as. */
function getWerewolfPresentedRoleId(roleId: RoleId, showRealIdentity: boolean): RoleId {
  return showRealIdentity ? roleId : getWerewolfShownRoleId(roleId);
}

/** `seerLabel`: the dual-seer number (1 or 2) when seer and mirrorSeer share a board; the name reads "X号预言家". */
function toCardRole(displayId: RoleId, seerLabel: number | undefined): IdentityRevealRole {
  const description = toWerewolfDescriptionFields(displayId);
  if (description.length === 0) {
    throw new Error(`[FAIL-FAST] werewolf role ${displayId} has no card sections`);
  }
  return {
    name: seerLabel !== undefined ? `${seerLabel}号预言家` : getRoleDisplayName(displayId),
    description,
  };
}

function factionDetail(displayId: RoleId): RevealTextDetail {
  return {
    kind: 'text',
    label: '阵营',
    value: getFactionName(displayId),
    valueTestId: null,
    emphasis: 'plain',
  };
}

/**
 * The owner's own card in the identity reveal: the shown identity (a disguise reveals as the role
 * it is shown as), its line art and scene, and the faction row.
 */
export function toWerewolfIdentityReveal(
  roleId: RoleId,
  seerLabel: number | undefined,
): IdentityRevealContent {
  const displayId = getWerewolfPresentedRoleId(roleId, false);
  return {
    role: toCardRole(displayId, seerLabel),
    art: getRevealArt(displayId),
    face: {
      kind: 'role',
      portrait: getRevealCardPortrait(displayId),
      details: [factionDetail(displayId)],
      news: null,
    },
  };
}

/**
 * A role's introduction (a board role, the room's role preview, the config screen): the presented
 * identity — the real one in the judge's view (`showRealIdentity`, skipping the displayAs
 * disguise), else the role it is shown as — with its faction row and its faction's scene. The
 * caller adds the variant switch and its keys.
 */
export function toWerewolfRoleIntro(
  roleId: RoleId,
  showRealIdentity: boolean,
): IdentityIntroContent & {
  readonly displayId: RoleId;
  readonly face: Extract<RevealFace, { readonly kind: 'role' }>;
} {
  const displayId = getWerewolfPresentedRoleId(roleId, showRealIdentity);
  return {
    displayId,
    role: toCardRole(displayId, undefined),
    background: getRoleRevealBackground(displayId),
    face: {
      kind: 'role',
      portrait: getRolePortrait(displayId),
      details: [factionDetail(displayId)],
      news: null,
    },
  };
}
