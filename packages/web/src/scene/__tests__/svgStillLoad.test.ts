import { FRAME_IDS, PET_IDS } from '@game-judge/game-engine/product/rewards';
import { describe, expect, it, vi } from 'vitest';

import { decorationStillUrl } from '@/scene/decorationStill';
import { loadSvgStillUrl, type SvgThumbTarget } from '@/scene/rewardStillFrame';

vi.mock('@/scene/decorationStill', () => ({
  decorationStillUrl: vi.fn(async (spec: { id: string }) => `data:image/svg+xml,${spec.id}`),
}));

function firstTwo<Id extends string>(ids: readonly Id[]): readonly [Id, Id] {
  const [first, second] = ids;
  if (first === undefined || second === undefined) throw new Error('catalog has under 2 ids');
  return [first, second];
}

const [FIRST_FRAME, SECOND_FRAME] = firstTwo(FRAME_IDS);
const [FIRST_PET, SECOND_PET] = firstTwo(PET_IDS);

async function expectOneStillPerTarget(target: SvgThumbTarget): Promise<void> {
  vi.mocked(decorationStillUrl).mockClear();
  const still = loadSvgStillUrl(target);
  expect(loadSvgStillUrl({ ...target })).toBe(still);
  await expect(still).resolves.toBe(`data:image/svg+xml,${target.id}`);
  expect(loadSvgStillUrl(target)).toBe(still);
  expect(decorationStillUrl).toHaveBeenCalledTimes(1);
}

async function expectFailureKept(target: SvgThumbTarget): Promise<void> {
  vi.mocked(decorationStillUrl).mockClear();
  vi.mocked(decorationStillUrl).mockRejectedValueOnce(new Error(`Still "${target.id}" failed`));
  const still = loadSvgStillUrl(target);
  await expect(still).rejects.toThrow(`Still "${target.id}" failed`);
  expect(loadSvgStillUrl(target)).toBe(still);
  expect(decorationStillUrl).toHaveBeenCalledTimes(1);
}

/**
 * The bake's bench builds a still's promise during render and reads it with `use()`; a fresh
 * promise on the re-render after it settles would suspend the tile forever, and a fresh attempt
 * after a failure would suspend it again instead of reaching the error boundary.
 */
describe('SVG stills: one promise per reward, composed once', () => {
  it('frames', () => expectOneStillPerTarget({ kind: 'frame', id: FIRST_FRAME }));
  it('pets', () => expectOneStillPerTarget({ kind: 'pet', id: FIRST_PET }));
});

describe('SVG stills: a failed still keeps its rejection', () => {
  it('frames', () => expectFailureKept({ kind: 'frame', id: SECOND_FRAME }));
  it('pets', () => expectFailureKept({ kind: 'pet', id: SECOND_PET }));
});
