import type { Rarity } from '../catalog';
import { type DrawType, PITY_THRESHOLD, rollRarity } from '../gacha';

/**
 * The pity invariant the five-pull promise rests on (「5 张 · 至少 1 张稀有以上」): with the
 * count carried across requests the way the worker carries it, any PITY_THRESHOLD consecutive
 * draws hold at least one pity-tier card, from any starting count, even when every roll lands
 * on common.
 */
const PITY_TIER: Readonly<Record<DrawType, readonly Rarity[]>> = {
  normal: ['rare', 'epic', 'legendary', 'mythic'],
  golden: ['epic', 'legendary', 'mythic'],
};
/** The top of [0, 100): common in both tables. */
const ALL_COMMON_ROLL = 99.99;

describe('gacha pity contract', () => {
  it('a five-pull is five draws', () => {
    expect(PITY_THRESHOLD).toBe(5);
  });

  it.each(['normal', 'golden'] as const)(
    '%s: every window of PITY_THRESHOLD draws has a pity-tier card from any start',
    (drawType) => {
      for (let start = 0; start < PITY_THRESHOLD; start += 1) {
        let pity = start;
        const rarities: Rarity[] = [];
        for (let draw = 0; draw < PITY_THRESHOLD * 4; draw += 1) {
          const { rarity, pityReset } = rollRarity(drawType, pity, ALL_COMMON_ROLL);
          rarities.push(rarity);
          pity = pityReset ? 0 : pity + 1;
        }
        for (let at = 0; at + PITY_THRESHOLD <= rarities.length; at += 1) {
          const window = rarities.slice(at, at + PITY_THRESHOLD);
          expect(window.some((rarity) => PITY_TIER[drawType].includes(rarity))).toBe(true);
        }
      }
    },
  );
});
