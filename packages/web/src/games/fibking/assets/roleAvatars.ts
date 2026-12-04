/** FibKing role-card image registry: the compressed 512px WebP portraits. */
import type { FibRole } from '@game-judge/game-engine/games/fibking/public';

import type { RolePortraitImage } from '@/components/RolePortrait';

import fibber from '../../../../../../assets/avatars/web/fibber.webp';
import guesser from '../../../../../../assets/avatars/web/guesser.webp';
import honest from '../../../../../../assets/avatars/web/honest.webp';

const FIBKING_ROLE_IMAGE_MAP: Readonly<Record<FibRole, string>> = {
  fibber,
  honest,
  guesser,
};

/** Resolve FibKing role IDs to the game's hand-drawn role-card asset URLs. */
export function getRoleAvatar(roleId: FibRole): string {
  return FIBKING_ROLE_IMAGE_MAP[roleId];
}

/** A FibKing role's portrait. */
export function getRolePortrait(roleId: FibRole): RolePortraitImage {
  return { gameType: 'fibking', roleId, url: getRoleAvatar(roleId) };
}

/** Every FibKing board can deal all three public role kinds. */
export const FIBKING_ROLE_PORTRAITS: readonly string[] = Object.values(FIBKING_ROLE_IMAGE_MAP);

/** Every Fibking role portrait: the pool a gacha pack's cover is drawn from. */
export const FIBKING_ROLE_PORTRAIT_IMAGES: readonly RolePortraitImage[] = Object.entries(
  FIBKING_ROLE_IMAGE_MAP,
).map(([roleId, url]): RolePortraitImage => ({ gameType: 'fibking', roleId, url }));
