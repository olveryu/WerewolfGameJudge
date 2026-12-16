import {
  PET_IDS,
  type PetSelection,
  resolveRandomPet,
} from '@game-judge/game-engine/product/rewards';

describe('seat pet random selection', () => {
  it('picks from the twenty-six pets of the reward catalog', () => {
    expect(PET_IDS).toHaveLength(26);
    expect(PET_IDS).toEqual(
      expect.arrayContaining([
        'fateDecree',
        'fateReweave',
        'oceanPearl',
        'unfoldLandscape',
        'moonPup',
        'soulLantern',
        'sacredScarab',
        'candleMothling',
        'porcelainDoll',
        'bellSprite',
        'apothecaryMouse',
        'mossFawn',
        'silverStoat',
        'cinderTortoise',
        'roulette',
        'roleHunt',
        'scratch',
        'tarot',
        'gachaMachine',
        'cardPick',
        'sealBreak',
        'chainShatter',
        'fortuneWheel',
        'meteorStrike',
        'filmRewind',
        'vortexCollapse',
      ]),
    );
    expect(PET_IDS).not.toContain('none');
    expect(PET_IDS).not.toContain('random');
  });

  it('keeps seed mappings deterministic within the current catalog', () => {
    for (const seed of ['a', 'b', 'c', '123', 'room1']) {
      expect(PET_IDS).toContain(resolveRandomPet(seed));
      expect(resolveRandomPet(seed)).toBe(resolveRandomPet(seed));
    }
  });

  it('deterministically avoids the previous pet', () => {
    for (let index = 0; index < 1_000; index += 1) {
      const seed = `anti-repeat-${index}`;
      const previous = resolveRandomPet(seed);
      const next = resolveRandomPet(seed, previous);
      expect(next).not.toBe(previous);
      expect(next).toBe(resolveRandomPet(seed, previous));
    }
  });

  it('types the configured pet, including the account-level choices', () => {
    const configured: PetSelection = 'random';
    expect(configured).toBe('random');
  });
});
