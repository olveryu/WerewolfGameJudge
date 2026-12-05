import type { Rarity } from '../catalog';
import { REWARD_POOL, SHARD_VALUES } from '../catalog';
import { openPack, PACK_FLOOR, PACK_SIZE, type PackType } from '../gacha';

/**
 * The pack's own floor (「5 张 · 至少 1 张稀有以上」, golden 「史诗以上」): it lives inside one pack
 * and carries nothing across packs.
 */
const RANK: Readonly<Record<Rarity, number>> = {
  common: 0,
  rare: 1,
  epic: 2,
  legendary: 3,
  mythic: 4,
};

/** An RNG returning `values` in order, failing fast once they run out. */
function scripted(values: readonly number[]): () => number {
  let next = 0;
  return () => {
    const value = values[next];
    if (value === undefined) throw new Error(`scripted RNG ran out after ${next} values`);
    next += 1;
    return value;
  };
}

/** One card's two draws: the rarity roll (as a fraction of 100) then the pool pick. */
function card(rarityRoll: number, pick = 0): readonly number[] {
  return [rarityRoll / 100, pick];
}

const ALL_COMMON = 0.9999;

describe('openPack', () => {
  it('is five cards', () => {
    expect(PACK_SIZE).toBe(5);
    expect(openPack('normal', new Set(), Math.random)).toHaveLength(PACK_SIZE);
  });

  it.each([
    ['normal', 'rare'],
    ['golden', 'epic'],
  ] as const)(
    '%s: when the first four miss the floor the fifth is raised to %s and only it is tagged',
    (packType: PackType, floor: Rarity) => {
      expect(PACK_FLOOR[packType]).toBe(floor);
      const cards = openPack(
        packType,
        new Set(),
        scripted(Array.from({ length: PACK_SIZE }, () => card(ALL_COMMON * 100)).flat()),
      );
      expect(cards.map((dealt) => dealt.rarity)).toEqual([
        'common',
        'common',
        'common',
        'common',
        floor,
      ]);
      expect(cards.map((dealt) => dealt.isPityTriggered)).toEqual([
        false,
        false,
        false,
        false,
        true,
      ]);
    },
  );

  it('a golden pack whose rare cards miss its epic floor still raises the fifth', () => {
    // 10 is rare in the golden table: below the golden floor.
    const cards = openPack(
      'golden',
      new Set(),
      scripted([...card(10), ...card(10), ...card(10), ...card(10), ...card(10)].flat()),
    );
    expect(cards.map((dealt) => dealt.rarity)).toEqual(['rare', 'rare', 'rare', 'rare', 'epic']);
    expect(cards.at(-1)?.isPityTriggered).toBe(true);
  });

  it.each([0, 1, 2, 3])('a floor card dealt at %i leaves the fifth untouched', (at) => {
    const rolls = Array.from({ length: PACK_SIZE }, (_, index) =>
      card(index === at ? 5 : ALL_COMMON * 100),
    );
    const cards = openPack('normal', new Set(), scripted(rolls.flat()));
    expect(cards.at(-1)?.rarity).toBe('common');
    expect(cards.some((dealt) => dealt.isPityTriggered)).toBe(false);
  });

  it('a natural floor-tier fifth card is not tagged', () => {
    const rolls = [...Array.from({ length: 4 }, () => card(ALL_COMMON * 100)), card(5)];
    const cards = openPack('normal', new Set(), scripted(rolls.flat()));
    expect(cards.at(-1)?.rarity).toBe('rare');
    expect(cards.at(-1)?.isPityTriggered).toBe(false);
  });

  it('every pack holds a floor-tier card over many random packs, and highs are never lowered', () => {
    for (const packType of ['normal', 'golden'] as const) {
      for (let pack = 0; pack < 2000; pack += 1) {
        const cards = openPack(packType, new Set(), Math.random);
        expect(cards.some((dealt) => RANK[dealt.rarity] >= RANK[PACK_FLOOR[packType]])).toBe(true);
        cards.slice(0, -1).forEach((dealt) => expect(dealt.isPityTriggered).toBe(false));
      }
    }
  });

  it('counts an item dealt earlier in the same pack as a duplicate that pays shards', () => {
    const first = REWARD_POOL.find((item) => item.rarity === 'common');
    if (first === undefined) throw new Error('catalog has no common item');
    const cards = openPack(
      'normal',
      new Set(),
      scripted([...card(50), ...card(50), ...card(50), ...card(5), ...card(50)].flat()),
    );
    expect(cards[0]).toMatchObject({ reward: first, isDuplicate: false, shardsAwarded: 0 });
    expect(cards[1]).toMatchObject({
      reward: first,
      isDuplicate: true,
      shardsAwarded: SHARD_VALUES.common,
    });
  });

  it('counts an item owned before the pack as a duplicate', () => {
    const owned = REWARD_POOL.find((item) => item.rarity === 'common');
    if (owned === undefined) throw new Error('catalog has no common item');
    const cards = openPack(
      'normal',
      new Set([owned.id]),
      scripted([...card(50), ...card(5), ...card(50), ...card(50), ...card(50)].flat()),
    );
    expect(cards[0]).toMatchObject({ reward: owned, isDuplicate: true });
  });

  it('fails fast when the RNG violates its unit-interval contract', () => {
    expect(() => openPack('normal', new Set(), () => 1)).toThrow('[FAIL-FAST]');
    expect(() => openPack('normal', new Set(), () => Number.NaN)).toThrow('[FAIL-FAST]');
  });
});
