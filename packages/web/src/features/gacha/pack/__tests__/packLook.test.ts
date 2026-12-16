/** The pack's random look comes from the game catalog's own portraits; card colours are fixed by item. */
import { AVALON_ROLE_PORTRAIT_IMAGES } from '@/games/avalon/assets/roleAvatars';
import { GAME_ROLE_PORTRAITS } from '@/games/catalog';
import { FIBKING_ROLE_PORTRAIT_IMAGES } from '@/games/fibking/assets/roleAvatars';
import { SECRETHITLER_ROLE_PORTRAIT_IMAGES } from '@/games/secrethitler/assets/roleAvatars';
import { UNDERCOVER_ROLE_PORTRAIT_IMAGES } from '@/games/undercover/assets/roleAvatars';
import { WEREWOLF_ROLE_PORTRAIT_IMAGES } from '@/games/werewolf/assets/roleAvatars';

import {
  cardColorOf,
  commonCardColor,
  pickPackLook,
  retirePackLook,
  upcomingPackLook,
} from '../packLook';

describe('pack look', () => {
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

  it('never dresses the golden pack in ochre', () => {
    for (let step = 0; step < 50; step++) {
      const value = step / 50;
      expect(pickPackLook('golden', () => value).palette).not.toBe('ochre');
    }
  });

  it('gives a common card its colour word, the same colour every time, and no colour above common', () => {
    expect(commonCardColor('pulseRed')).toBe('wine');
    expect(commonCardColor('slideUpAmberEnter')).toBe('ochre');
    expect(commonCardColor('avatarCommon01')).toBe(commonCardColor('avatarCommon01'));
    expect(cardColorOf('rare', 'pulseRed')).toBeNull();
    expect(cardColorOf('common', 'pulseRed')).toBe('wine');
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
