import { pickHomeHero } from '@/features/home/model/homeHero';
import { GAME_ROLE_PORTRAITS } from '@/games/catalog';

describe('homeHero', () => {
  it('can show each production portrait, with a distinct identity across games', () => {
    const count = GAME_ROLE_PORTRAITS.length;
    const draws = GAME_ROLE_PORTRAITS.map((_, index) =>
      pickHomeHero(() => (index + 0.5) / count, undefined),
    );
    expect(new Set(draws.map(({ id }) => id)).size).toBe(count);
    expect(draws.map(({ image }) => image)).toEqual(GAME_ROLE_PORTRAITS.map(({ image }) => image));
  });

  it('leaves every other portrait available after a reload', () => {
    const previous = pickHomeHero(() => 0.5, undefined);
    const count = GAME_ROLE_PORTRAITS.length - 1;
    const ids = Array.from(
      { length: count },
      (_, i) => pickHomeHero(() => (i + 0.5) / count, previous.id).id,
    );
    expect(new Set(ids).size).toBe(count);
    expect(ids).not.toContain(previous.id);
  });

  it('fails fast on a random source outside [0, 1)', () => {
    expect(() => pickHomeHero(() => 1, undefined)).toThrow('[FAIL-FAST]');
  });
});
