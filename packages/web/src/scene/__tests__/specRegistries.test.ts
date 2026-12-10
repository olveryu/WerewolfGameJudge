import { FRAME_IDS, PET_IDS, SEAT_ANIMATION_IDS } from '@game-judge/game-engine/product/rewards';
import { describe, expect, it } from 'vitest';

import { loadEntranceSpec } from '@/scene/entrances/registry';
import { loadFrameSpec } from '@/scene/frames/registry';
import { loadPetSpec } from '@/scene/pets/registry';

async function expectOnePromisePerId<Id extends string>(
  ids: readonly Id[],
  load: (id: Id) => Promise<{ readonly id: string }>,
): Promise<void> {
  const [first, second] = ids;
  if (first === undefined || second === undefined) throw new Error('catalog has under 2 ids');
  const loading = load(first);
  expect(load(first)).toBe(loading);
  expect(load(second)).not.toBe(loading);
  await expect(loading).resolves.toMatchObject({ id: first });
  expect(load(first)).toBe(loading);
}

/**
 * Seats read these specs with `use()`, which re-renders on settle and must meet the same promise
 * again: a fresh promise per call would suspend the seat forever.
 */
describe('decoration spec registries: one promise per id, shared by every call', () => {
  it('frames', () => expectOnePromisePerId(FRAME_IDS, loadFrameSpec));
  it('pets', () => expectOnePromisePerId(PET_IDS, loadPetSpec));
  it('entrances', () => expectOnePromisePerId(SEAT_ANIMATION_IDS, loadEntranceSpec));
});
