import type { RolePortraitImage } from '@/components/RolePortrait';

import fascist from '../../../../../../assets/avatars/web/fascist.webp';
import hitler from '../../../../../../assets/avatars/web/hitler.webp';
import liberal from '../../../../../../assets/avatars/web/liberal.webp';

const SECRETHITLER_ROLE_IMAGE_MAP: Readonly<Record<string, string>> = {
  liberal,
  fascist,
  hitler,
};

const SECRETHITLER_BOARD_ROLE_PORTRAITS = [liberal, fascist, hitler] as const;

/** Resolve a Secret Hitler identity to its role portrait. */
export function getRoleAvatar(roleId: string): string {
  const image = SECRETHITLER_ROLE_IMAGE_MAP[roleId];
  if (image === undefined)
    throw new Error(`[FAIL-FAST] Missing Secret Hitler portrait for ${roleId}`);
  return image;
}

/** The one way a Secret Hitler identity becomes a portrait. */
export function getRolePortrait(roleId: string): RolePortraitImage {
  return { gameType: 'secrethitler', roleId, url: getRoleAvatar(roleId) };
}

/** The public board can display any of the game's role portraits. */
export function getBoardRolePortraits(): readonly string[] {
  return SECRETHITLER_BOARD_ROLE_PORTRAITS;
}

/** Every Secret Hitler role portrait: the pool a gacha pack's cover is drawn from. */
export const SECRETHITLER_ROLE_PORTRAIT_IMAGES: readonly RolePortraitImage[] = Object.entries(
  SECRETHITLER_ROLE_IMAGE_MAP,
).map(([roleId, url]): RolePortraitImage => ({ gameType: 'secrethitler', roleId, url }));
