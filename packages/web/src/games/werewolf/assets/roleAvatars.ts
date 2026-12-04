/** Resolve Werewolf role IDs to the product's hand-drawn avatar assets. */

import {
  getAllRoleIds,
  getWerewolfBoardPortraitRoleIds,
  isValidRoleId,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import { getHandDrawnPortraitUrl } from '@/components/avatar/avatarSources';
import type { RolePortraitImage } from '@/components/RolePortrait';

export function getRoleAvatar(roleId: RoleId): string {
  return getHandDrawnPortraitUrl(roleId);
}

/** The one way a Werewolf role id becomes a portrait; an id no role has is a broken input. */
export function getRolePortrait(roleId: string): RolePortraitImage {
  if (!isValidRoleId(roleId)) throw new Error(`[FAIL-FAST] Unknown werewolf role ${roleId}`);
  return { gameType: 'werewolf', roleId, url: getRoleAvatar(roleId) };
}

/** Portraits for the public board: the engine lists every role this board can show. */
export function getBoardRolePortraits(templateRoles: readonly RoleId[]): readonly string[] {
  return getWerewolfBoardPortraitRoleIds(templateRoles).map(
    (roleId) => getRolePortrait(roleId).url,
  );
}

/** Every Werewolf role portrait, one per engine role: the pool a gacha pack's cover is drawn from. */
export const WEREWOLF_ROLE_PORTRAIT_IMAGES: readonly RolePortraitImage[] =
  getAllRoleIds().map(getRolePortrait);
