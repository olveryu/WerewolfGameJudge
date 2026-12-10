import { FRAME_IDS, PET_IDS, type RewardType } from '@game-judge/game-engine/product/rewards';
import { act, render, type RenderResult } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { decorationStillUrl } from '@/scene/decorationStill';

import { PackCardArt } from '../PackCardArt';

vi.mock('@/scene/decorationStill', () => ({
  decorationStillUrl: vi.fn(async (spec: { id: string }) => `data:image/svg+xml,${spec.id}`),
}));

let productUi: ClientProductUi;

beforeAll(async () => {
  productUi = await loadClientProductUi();
});

beforeEach(() => {
  vi.mocked(decorationStillUrl).mockClear();
  return () => {
    vi.restoreAllMocks();
  };
});

/** The still is decorative (`alt=""`), so it has no accessible role to query by. */
function stillImage(view: RenderResult): HTMLImageElement | null {
  return view.container.querySelector('img');
}

async function expectStillDrawnFromOneLoad<Id extends string>(
  rewardType: RewardType,
  ids: readonly Id[],
): Promise<void> {
  const [rewardId] = ids;
  if (rewardId === undefined) throw new Error('empty catalog');
  // React reports, through console.error, a retry that reads a different promise than the render
  // that suspended ("suspended by an uncached promise"); the card must read the cached one.
  const reactErrors = vi.spyOn(console, 'error');
  let view: RenderResult | undefined;
  // eslint-disable-next-line testing-library/no-unnecessary-act -- the sync act inside render leaves the use() retry unflushed; only an async act settles it.
  await act(async () => {
    view = render(
      <PackCardArt rewardType={rewardType} rewardId={rewardId} productUi={productUi} />,
    );
  });
  if (view === undefined) throw new Error('The card did not mount');
  expect(stillImage(view)).toHaveAttribute('src', `data:image/svg+xml,${rewardId}`);
  expect(decorationStillUrl).toHaveBeenCalledTimes(1);
  expect(reactErrors).not.toHaveBeenCalled();
}

describe('PackCardArt: an SVG still shows from one load', () => {
  it('frames', () => expectStillDrawnFromOneLoad('frame', FRAME_IDS));
  it('pets', () => expectStillDrawnFromOneLoad('roleRevealEffect', PET_IDS));
});
