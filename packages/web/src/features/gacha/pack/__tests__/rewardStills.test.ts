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

async function expectFailureKept<Id extends string>(
  ids: readonly Id[],
  load: (id: Id) => Promise<string>,
): Promise<void> {
  // The first id's still is already cached by the success case.
  const id = ids[1];
  if (id === undefined) throw new Error('catalog has under 2 ids');
  vi.mocked(decorationStillUrl).mockClear();
  vi.mocked(decorationStillUrl).mockRejectedValueOnce(new Error(`Still "${id}" failed`));
  const still = load(id);
  await expect(still).rejects.toThrow(`Still "${id}" failed`);
  expect(load(id)).toBe(still);
  expect(decorationStillUrl).toHaveBeenCalledTimes(1);
}

/**
 * `PackCardArt` builds a still's promise during render and reads it with `use()`; a fresh
 * promise on the re-render after it settles would suspend the card forever, and a fresh attempt
 * after a failure would suspend it again instead of reaching the error boundary.
 */
describe('SVG reward stills: one promise per id, drawn once', () => {
  it('frames', () => expectOneStillPerId(FRAME_IDS, loadFrameStillUrl));
  it('pets', () => expectOneStillPerId(PET_IDS, loadPetStillUrl));
});

describe('SVG reward stills: a failed still keeps its rejection', () => {
  it('frames', () => expectFailureKept(FRAME_IDS, loadFrameStillUrl));
  it('pets', () => expectFailureKept(PET_IDS, loadPetStillUrl));
});
