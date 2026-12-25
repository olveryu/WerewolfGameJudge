/** The pack's random portrait and the papers used to display its contents. */
import { CARD_PAPERS, RARITY_VISUAL } from '@/config/rarityVisual';
import { PACK_PAPERS } from '@/features/gacha/gachaPalette';
import { AVALON_ROLE_PORTRAIT_IMAGES } from '@/games/avalon/assets/roleAvatars';
import { GAME_ROLE_PORTRAITS } from '@/games/catalog';
import { FIBKING_ROLE_PORTRAIT_IMAGES } from '@/games/fibking/assets/roleAvatars';
import { SECRETHITLER_ROLE_PORTRAIT_IMAGES } from '@/games/secrethitler/assets/roleAvatars';
import { UNDERCOVER_ROLE_PORTRAIT_IMAGES } from '@/games/undercover/assets/roleAvatars';
import { WEREWOLF_ROLE_PORTRAIT_IMAGES } from '@/games/werewolf/assets/roleAvatars';
import { colors } from '@/theme/colors';
import { contrast } from '@/theme/colorUtils';

import { pickPackLook, retirePackLook, upcomingPackLook } from '../packLook';

describe('pack look', () => {
  it.each(Object.values(RARITY_VISUAL))(
    'keeps $label readable outside the dark stage',
    ({ color }) => {
      for (const surface of [colors.background, colors.surface]) {
        expect(contrast(color, surface)).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it.each([...Object.entries(PACK_PAPERS), ...Object.entries(CARD_PAPERS)])(
    'keeps small print readable on %s paper',
    (_, paper) => {
      expect(contrast(paper.ink, paper.stock)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('draws from every game-owned role portrait, each under its own game', () => {
    const byGame = new Map<string, number>();
    for (const { displayName } of GAME_ROLE_PORTRAITS) {
      byGame.set(displayName, (byGame.get(displayName) ?? 0) + 1);
    }
    expect(GAME_ROLE_PORTRAITS).toHaveLength(
      [
        WEREWOLF_ROLE_PORTRAIT_IMAGES,
        FIBKING_ROLE_PORTRAIT_IMAGES,
        UNDERCOVER_ROLE_PORTRAIT_IMAGES,
        AVALON_ROLE_PORTRAIT_IMAGES,
        SECRETHITLER_ROLE_PORTRAIT_IMAGES,
      ].reduce((sum, images) => sum + images.length, 0),
    );
    expect(byGame.size).toBe(5);
    const werewolf = GAME_ROLE_PORTRAITS.filter(({ image }) =>
      WEREWOLF_ROLE_PORTRAIT_IMAGES.includes(image),
    );
    expect(new Set(werewolf.map(({ displayName }) => displayName)).size).toBe(1);
  });

  it('names the pack after the picked portrait’s game', () => {
    for (let step = 0; step < 20; step++) {
      const value = step / 20;
      const look = pickPackLook('normal', () => value);
      const entry = GAME_ROLE_PORTRAITS.find(({ image }) => image === look.portrait);
      expect(entry?.displayName).toBe(look.gameName);
    }
  });

  it('keeps the upcoming look until the stack that showed it retires it', () => {
    const upcoming = upcomingPackLook('normal');
    expect(upcomingPackLook('normal')).toBe(upcoming);
    expect(upcomingPackLook('golden')).not.toBe(upcoming);
    retirePackLook(upcoming);
    const next = upcomingPackLook('normal');
    expect(next).not.toBe(upcoming);
    // A stale look does not retire the one drawn after it.
    retirePackLook(upcoming);
    expect(upcomingPackLook('normal')).toBe(next);
    retirePackLook(next);
  });
});
