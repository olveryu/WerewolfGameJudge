/**
 * Every seat flair and seat entrance has its baked still, no still is left without a reward, and
 * no still is stale: each one's frame (where it is taken and what decides the picture there) is
 * pinned in `assets/reward-thumbs/manifest.json`. A spec change that moves the frame fails here;
 * re-bake those ids (`scripts/reward-thumbs/README.md`), then update the manifest with `-u`.
 */
import { SEAT_ANIMATION_IDS, SEAT_FLAIR_IDS } from '@game-judge/game-engine/product/rewards';

import { rewardStillFingerprint } from '@/scene/rewardStillFrame';

import { bakedRewardStillIds, getBakedRewardStillUrl } from '../rewardStills';

const MANIFEST = '../../../../../../../assets/reward-thumbs/manifest.json';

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

  it('every still was baked from its spec’s current frame', async () => {
    const manifest: Record<string, unknown> = {};
    for (const id of [...SEAT_FLAIR_IDS].sort()) {
      manifest[`seatFlair:${id}`] = await rewardStillFingerprint({ kind: 'seatFlair', id });
    }
    for (const id of [...SEAT_ANIMATION_IDS].sort()) {
      manifest[`seatAnimation:${id}`] = await rewardStillFingerprint({ kind: 'seatAnimation', id });
    }
    await expect(`${JSON.stringify(manifest, null, 2)}\n`).toMatchFileSnapshot(MANIFEST);
  });
});
