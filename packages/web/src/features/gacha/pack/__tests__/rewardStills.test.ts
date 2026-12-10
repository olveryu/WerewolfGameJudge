import { FRAME_IDS, PET_IDS } from '@game-judge/game-engine/product/rewards';
import { describe, expect, it, vi } from 'vitest';

import { decorationStillUrl } from '@/scene/decorationStill';

import { loadFrameStillUrl, loadPetStillUrl } from '../rewardStills';

vi.mock('@/scene/decorationStill', () => ({
  decorationStillUrl: vi.fn(async (spec: { id: string }) => `data:image/svg+xml,${spec.id}`),
}));

async function expectOneStillPerId<Id extends string>(
  ids: readonly Id[],
  load: (id: Id) => Promise<string>,
): Promise<void> {
  const [id] = ids;
  if (id === undefined) throw new Error('empty catalog');
  vi.mocked(decorationStillUrl).mockClear();
  const still = load(id);
  expect(load(id)).toBe(still);
  await expect(still).resolves.toBe(`data:image/svg+xml,${id}`);
  expect(load(id)).toBe(still);
  expect(decorationStillUrl).toHaveBeenCalledTimes(1);
}

/**
 * `PackCardArt` builds a still's promise during render and reads it with `use()`; a fresh
 * promise on the re-render after it settles would suspend the card forever.
 */
describe('SVG reward stills: one promise per id, drawn once', () => {
  it('frames', () => expectOneStillPerId(FRAME_IDS, loadFrameStillUrl));
  it('pets', () => expectOneStillPerId(PET_IDS, loadPetStillUrl));
});
