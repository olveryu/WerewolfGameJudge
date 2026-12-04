/** Every seat flair and seat entrance has its baked still, and no still is left without a reward. */
import { SEAT_ANIMATION_IDS, SEAT_FLAIR_IDS } from '@game-judge/game-engine/product/rewards';

import { bakedRewardStillIds, getBakedRewardStillUrl } from '../rewardStills';

describe('baked reward stills', () => {
  it.each([
    ['seatFlair', SEAT_FLAIR_IDS],
    ['seatAnimation', SEAT_ANIMATION_IDS],
  ] as const)('%s: one still per catalog id, none extra', (kind, ids) => {
    expect([...bakedRewardStillIds(kind)].sort()).toEqual([...ids].sort());
    for (const id of ids) expect(getBakedRewardStillUrl(kind, id)).toMatch(/\.webp/);
  });

  it('fails fast on an id with no still', () => {
    expect(() => getBakedRewardStillUrl('seatFlair', 'no-such-flair')).toThrow(/FAIL-FAST/);
  });
});
