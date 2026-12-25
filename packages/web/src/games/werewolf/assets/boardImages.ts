import {
  PRESET_TEMPLATES,
  type RoleId,
  TemplateCategory,
} from '@game-judge/game-engine/games/werewolf/public';

import { getKeyRoles } from '@/games/werewolf/screens/ConfigScreen/configHelpers';

import { getBoardRevealArtUrls } from './revealArt';
import { getBoardRolePortraits, getRolePortrait } from './roleAvatars';

/** One cover per visible classic board, in picker order. */
export function boardPickerImages(): string[] {
  return PRESET_TEMPLATES.filter((board) => board.category === TemplateCategory.Classic).flatMap(
    (board) => getKeyRoles(board.roles, 1).map((role) => getRolePortrait(role.roleId).url),
  );
}

/** Never pass a private hand here. Config drafts and room snapshots use the same public list. */
export function boardImages(roles: readonly RoleId[]): readonly string[] {
  return [...getBoardRolePortraits(roles), ...getBoardRevealArtUrls(roles)];
}
