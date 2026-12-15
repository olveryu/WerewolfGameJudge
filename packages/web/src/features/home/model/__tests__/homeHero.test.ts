import {
  getHomeHeroArt,
  HOME_HERO_IDS,
  isHomeHeroId,
  pickHomeHero,
} from '@/features/home/model/homeHero';

describe('homeHero', () => {
  it('serves every picture at three widths', () => {
    for (const id of HOME_HERO_IDS) {
      const art = getHomeHeroArt(id);
      expect(art.srcSet.split(', ').map((entry) => entry.split(' ')[1])).toEqual([
        '960w',
        '1440w',
        '1920w',
      ]);
      expect(art.srcSet.startsWith(`${art.src} `)).toBe(true);
    }
  });

  it('picks uniformly over all pictures when none was shown', () => {
    expect(pickHomeHero(() => 0, undefined)).toBe('r01');
    expect(pickHomeHero(() => 0.999, undefined)).toBe('r10');
  });

  it('never repeats the picture shown last', () => {
    expect(pickHomeHero(() => 0, 'r01')).toBe('r02');
    expect(pickHomeHero(() => 0.999, 'r10')).toBe('r09');
    const picks = new Set(
      Array.from({ length: 9 }, (_, index) => pickHomeHero(() => index / 9, 'r05')),
    );
    expect(picks.size).toBe(9);
    expect(picks.has('r05')).toBe(false);
  });

  it('fails fast on a random source outside [0, 1)', () => {
    expect(() => pickHomeHero(() => 1, undefined)).toThrow('[FAIL-FAST]');
  });

  it('recognises only listed ids', () => {
    expect(isHomeHeroId('r03')).toBe(true);
    expect(isHomeHeroId('r11')).toBe(false);
  });
});
