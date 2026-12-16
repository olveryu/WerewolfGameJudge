/**
 * Every stage-drawn reward (frame, seat flair, seat entrance, seat pet) has its baked still, no
 * still is left without a reward, and no still is stale: what each is baked from (a timeline
 * frame and the picture there, or a frame's or pet's SVG still) is pinned in
 * `assets/reward-thumbs/manifest.json`. A spec change that moves it fails here; re-bake those
 * ids (`scripts/reward-thumbs/README.md`), then update the manifest with `-u`. Ink collection
 * bitmaps an SVG still embeds are read from the bundled asset files.
 */
import { readFile } from 'node:fs/promises';

import {
  FRAME_IDS,
  PET_IDS,
  SEAT_ANIMATION_IDS,
  SEAT_FLAIR_IDS,
} from '@game-judge/game-engine/product/rewards';

import { bundledAssetPath } from '@/scene/__tests__/bundledAsset';
import { rewardStillFingerprint } from '@/scene/rewardStillFrame';

import { bakedRewardStillIds, getBakedRewardStillUrl } from '../rewardStills';

const MANIFEST = '../../../../../../../assets/reward-thumbs/manifest.json';

/**
 * The file as a fetch response whose body reads as the page's own `Blob`: Node's `Response`
 * yields a Node `Blob`, which jsdom's `FileReader` rejects.
 */
async function fetchBundledAsset(url: string): Promise<Response> {
  const bytes = await readFile(bundledAssetPath(url));
  return Object.assign(new Response(null, { status: 200 }), {
    blob: () => Promise.resolve(new Blob([bytes], { type: 'image/webp' })),
  });
}

describe('baked reward stills', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(fetchBundledAsset));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['frame', FRAME_IDS],
    ['seatFlair', SEAT_FLAIR_IDS],
    ['seatAnimation', SEAT_ANIMATION_IDS],
    ['pet', PET_IDS],
  ] as const)('%s: one still per catalog id, none extra', (kind, ids) => {
    expect([...bakedRewardStillIds(kind)].sort()).toEqual([...ids].sort());
    for (const id of ids) expect(getBakedRewardStillUrl(kind, id)).toMatch(/\.webp/);
  });

  it('fails fast on an id with no still', () => {
    expect(() => getBakedRewardStillUrl('seatFlair', 'no-such-flair')).toThrow(/FAIL-FAST/);
  });

  it('every still was baked from its spec’s current frame', async () => {
    const manifest: Record<string, unknown> = {};
    for (const id of [...FRAME_IDS].sort()) {
      manifest[`frame:${id}`] = await rewardStillFingerprint({ kind: 'frame', id });
    }
    for (const id of [...PET_IDS].sort()) {
      manifest[`pet:${id}`] = await rewardStillFingerprint({ kind: 'pet', id });
    }
    for (const id of [...SEAT_FLAIR_IDS].sort()) {
      manifest[`seatFlair:${id}`] = await rewardStillFingerprint({ kind: 'seatFlair', id });
    }
    for (const id of [...SEAT_ANIMATION_IDS].sort()) {
      manifest[`seatAnimation:${id}`] = await rewardStillFingerprint({ kind: 'seatAnimation', id });
    }
    await expect(`${JSON.stringify(manifest, null, 2)}\n`).toMatchFileSnapshot(MANIFEST);
  });
});
