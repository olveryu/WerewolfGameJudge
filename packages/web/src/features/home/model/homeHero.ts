import type { RolePortraitImage } from '@/components/RolePortrait';
import { GAME_ROLE_PORTRAITS } from '@/games/catalog';

export interface HomeHero {
  readonly id: string;
  readonly image: RolePortraitImage;
}

/** Draw uniformly from the same production portraits as pack covers, excluding the last cover. */
export function pickHomeHero(random: () => number, lastId: string | undefined): HomeHero {
  const pool = GAME_ROLE_PORTRAITS.map(({ image }) => ({
    id: `${image.gameType}:${image.roleId}`,
    image,
  }));
  const choices = pool.length === 1 ? pool : pool.filter(({ id }) => id !== lastId);
  const draw = random();
  if (!(draw >= 0 && draw < 1)) {
    throw new Error('[FAIL-FAST] Home hero random source left [0, 1)');
  }
  const hero = choices[Math.floor(draw * choices.length)];
  if (!hero) throw new Error('[FAIL-FAST] No eligible Home portrait in the game catalogue');
  return hero;
}
