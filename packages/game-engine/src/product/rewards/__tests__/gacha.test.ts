import type { Rarity } from '../catalog';
import { RARITIES, REWARD_POOL, REWARD_TYPES, SHARD_COSTS } from '../catalog';
import { GOLDEN_RATES, NORMAL_RATES, rollRarity, selectReward } from '../gacha';

describe('gachaProbability', () => {
  // ── rollRarity ──────────────────────────────────────────────────────────

  describe('rollRarity', () => {
    it('rate tables sum to 100', () => {
      const sum = (rates: Readonly<Record<Rarity, number>>) =>
        Object.values(rates).reduce((total, rate) => total + rate, 0);
      expect(sum(NORMAL_RATES)).toBeCloseTo(100, 10);
      expect(sum(GOLDEN_RATES)).toBeCloseTo(100, 10);
    });

    it('uses the approved plan-one rates', () => {
      expect(NORMAL_RATES).toEqual({
        mythic: 0.06,
        legendary: 0.8,
        epic: 1.4,
        rare: 6,
        common: 91.74,
      });
      expect(GOLDEN_RATES).toEqual({
        mythic: 0.3,
        legendary: 3,
        epic: 4.5,
        rare: 15,
        common: 77.2,
      });
    });

    // Cumulative float sums put 0.06 + 0.8 a hair above 0.86, so each lower edge is probed just inside.
    it('should return correct rarity boundaries for a normal pack', () => {
      expect(rollRarity('normal', 0)).toBe('mythic');
      expect(rollRarity('normal', 0.059)).toBe('mythic');
      expect(rollRarity('normal', 0.06)).toBe('legendary');
      expect(rollRarity('normal', 0.859)).toBe('legendary');
      expect(rollRarity('normal', 0.8601)).toBe('epic');
      expect(rollRarity('normal', 2.259)).toBe('epic');
      expect(rollRarity('normal', 2.2601)).toBe('rare');
      expect(rollRarity('normal', 8.259)).toBe('rare');
      expect(rollRarity('normal', 8.2601)).toBe('common');
      expect(rollRarity('normal', 99.9)).toBe('common');
    });

    it('should return correct rarity boundaries for a golden pack', () => {
      expect(rollRarity('golden', 0)).toBe('mythic');
      expect(rollRarity('golden', 0.299)).toBe('mythic');
      expect(rollRarity('golden', 0.3)).toBe('legendary');
      expect(rollRarity('golden', 3.299)).toBe('legendary');
      expect(rollRarity('golden', 3.3)).toBe('epic');
      expect(rollRarity('golden', 7.799)).toBe('epic');
      expect(rollRarity('golden', 7.8)).toBe('rare');
      expect(rollRarity('golden', 22.799)).toBe('rare');
      expect(rollRarity('golden', 22.8)).toBe('common');
    });

    it.each(['normal', 'golden'] as const)(
      '%s distribution should match rates within 0.1%% over 100k trials',
      (packType) => {
        const rates = packType === 'golden' ? GOLDEN_RATES : NORMAL_RATES;
        const counts: Record<Rarity, number> = {
          common: 0,
          rare: 0,
          epic: 0,
          legendary: 0,
          mythic: 0,
        };
        const N = 100_000;
        for (let i = 0; i < N; i++) counts[rollRarity(packType, (i / N) * 100)]++;
        for (const rarity of RARITIES) {
          expect(Math.abs((counts[rarity] / N) * 100 - rates[rarity])).toBeLessThan(0.1);
        }
      },
    );

    it('fails fast for an out-of-range roll', () => {
      expect(() => rollRarity('normal', -0.001)).toThrow('[FAIL-FAST]');
      expect(() => rollRarity('normal', 100)).toThrow('[FAIL-FAST]');
      expect(() => rollRarity('normal', Number.NaN)).toThrow('[FAIL-FAST]');
    });
  });

  // ── selectReward ────────────────────────────────────────────────────────

  describe('selectReward', () => {
    it('offers fourteen mythics of each type and compensates duplicates', () => {
      const mythicPool = REWARD_POOL.filter((item) => item.rarity === 'mythic');
      expect(mythicPool.map((item) => item.type).sort()).toEqual(
        REWARD_TYPES.flatMap((type) => Array.from({ length: 14 }, () => type)).sort(),
      );
      mythicPool.forEach((reward, index) => {
        expect(
          selectReward('mythic', new Set([reward.id]), () => (index + 0.5) / mythicPool.length),
        ).toEqual({
          reward,
          isDuplicate: true,
          shardsAwarded: 600,
        });
      });
      expect(SHARD_COSTS.mythic).toBe(3600);
    });

    const deterministicRandom = () => 0; // always pick first

    it('should return item of target rarity', () => {
      const result = selectReward('epic', new Set(), deterministicRandom);
      expect(result.reward.rarity).toBe('epic');
      expect(result.isDuplicate).toBe(false);
      expect(result.shardsAwarded).toBe(0);
    });

    it('should mark duplicate and award shards for already-owned items', () => {
      const epicItems = REWARD_POOL.filter((i) => i.rarity === 'epic');
      const ownedIds = new Set([epicItems[0]!.id]);
      const result = selectReward('epic', ownedIds, deterministicRandom);
      expect(result.reward.id).toBe(epicItems[0]!.id);
      expect(result.isDuplicate).toBe(true);
      expect(result.shardsAwarded).toBe(50); // SHARD_VALUES.epic
    });

    it('should return item even when pool has owned items (allows duplicates)', () => {
      const epicItems = REWARD_POOL.filter((i) => i.rarity === 'epic');
      const ownedIds = new Set(epicItems.map((i) => i.id));
      const result = selectReward('epic', ownedIds, deterministicRandom);
      expect(result.isDuplicate).toBe(true);
      expect(result.shardsAwarded).toBe(50);
    });

    it('should respect the injected RNG', () => {
      const epicPool = REWARD_POOL.filter((i) => i.rarity === 'epic');
      const result = selectReward('epic', new Set(), () => 1 - Number.EPSILON);
      expect(result.reward.id).toBe(epicPool[epicPool.length - 1]!.id);
    });

    it('fails fast when the RNG violates its unit-interval contract', () => {
      expect(() => selectReward('epic', new Set(), () => -1)).toThrow('[FAIL-FAST]');
      expect(() => selectReward('epic', new Set(), () => 1)).toThrow('[FAIL-FAST]');
      expect(() => selectReward('epic', new Set(), () => Number.NaN)).toThrow('[FAIL-FAST]');
    });
  });

  // ── REWARD_POOL rarity distribution ─────────────────────────────────────

  describe('REWARD_POOL rarity counts', () => {
    it('should have correct total count', () => {
      expect(REWARD_POOL.length).toBe(1106);
    });

    it('should have correct rarity distribution', () => {
      const counts: Record<Rarity, number> = {
        common: 0,
        rare: 0,
        epic: 0,
        legendary: 0,
        mythic: 0,
      };
      for (const item of REWARD_POOL) {
        counts[item.rarity]++;
      }
      expect(counts.legendary).toBe(49);
      expect(counts.mythic).toBe(84);
      expect(counts.epic).toBe(222);
      expect(counts.rare).toBe(250);
      expect(counts.common).toBe(501);
    });

    it('should have correct per-type rarity distribution', () => {
      const byType: Record<string, Record<Rarity, number>> = {};
      for (const item of REWARD_POOL) {
        if (!byType[item.type])
          byType[item.type] = { common: 0, rare: 0, epic: 0, legendary: 0, mythic: 0 };
        byType[item.type]![item.rarity]++;
      }
      for (const counts of Object.values(byType)) expect(counts.mythic).toBe(14);
      // Avatars: L11/E38/R50/C101 = 200
      expect(byType['avatar']!.legendary).toBe(11);
      expect(byType['avatar']!.epic).toBe(38);
      expect(byType['avatar']!.rare).toBe(50);
      expect(byType['avatar']!.common).toBe(101);
      // Frames: L11/E39/R50/C100 = 200
      expect(byType['frame']!.legendary).toBe(11);
      expect(byType['frame']!.epic).toBe(39);
      expect(byType['frame']!.rare).toBe(50);
      expect(byType['frame']!.common).toBe(100);
      // SeatFlairs: L7/E53/R50/C100 = 210
      expect(byType['seatFlair']!.legendary).toBe(7);
      expect(byType['seatFlair']!.epic).toBe(53);
      expect(byType['seatFlair']!.rare).toBe(50);
      expect(byType['seatFlair']!.common).toBe(100);
      // NameStyles: L4/E46/R50/C100 = 200
      expect(byType['nameStyle']!.legendary).toBe(4);
      expect(byType['nameStyle']!.epic).toBe(46);
      expect(byType['nameStyle']!.rare).toBe(50);
      expect(byType['nameStyle']!.common).toBe(100);
      // SeatAnimations: L10/E40/R50/C100 = 200
      expect(byType['seatAnimation']!.legendary).toBe(10);
      expect(byType['seatAnimation']!.epic).toBe(40);
      expect(byType['seatAnimation']!.rare).toBe(50);
      expect(byType['seatAnimation']!.common).toBe(100);
    });
  });
});
