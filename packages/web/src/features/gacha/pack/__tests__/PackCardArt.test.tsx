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

/** Mounts a card and lets its `use()` retry settle. */
async function mountCard(rewardType: RewardType, rewardId: string): Promise<RenderResult> {
  let view: RenderResult | undefined;
  // eslint-disable-next-line testing-library/no-unnecessary-act -- the sync act inside render leaves the use() retry unflushed; only an async act settles it.
  await act(async () => {
    view = render(
      <PackCardArt rewardType={rewardType} rewardId={rewardId} productUi={productUi} />,
    );
  });
  if (view === undefined) throw new Error('The card did not mount');
  return view;
}

function catalogEntry<Id extends string>(ids: readonly Id[], index: number): Id {
  const id = ids[index];
  if (id === undefined) throw new Error(`The catalog has no entry ${index}`);
  return id;
}

async function expectStillDrawnFromOneLoad<Id extends string>(
  rewardType: RewardType,
  ids: readonly Id[],
): Promise<void> {
  const rewardId = catalogEntry(ids, 0);
  // React reports, through console.error, a retry that reads a different promise than the render
  // that suspended ("suspended by an uncached promise"); the card must read the cached one.
  const reactErrors = vi.spyOn(console, 'error');
  const view = await mountCard(rewardType, rewardId);
  expect(stillImage(view)).toHaveAttribute('src', `data:image/svg+xml,${rewardId}`);
  expect(decorationStillUrl).toHaveBeenCalledTimes(1);
  expect(reactErrors).not.toHaveBeenCalled();
}

/**
 * A reward already on screen is shown again by a new card: the opening deals it and the run's
 * summary then shows it (`GachaPage`), in its spread and in its rarity row. Every call site keys
 * the card by reward, so each showing is a new mount, not a re-render; a re-render with the same
 * reward reuses the compiler-memoized promise and cannot tell a cached promise from a new one.
 * The new card must read the promise React already saw fulfil, so it draws in its first render;
 * a new promise for the same still suspends it and leaves the art window blank until the retry.
 */
async function expectShownAgainWithoutSuspending<Id extends string>(
  rewardType: RewardType,
  ids: readonly Id[],
): Promise<void> {
  const rewardId = catalogEntry(ids, 1);
  const reactErrors = vi.spyOn(console, 'error');
  await mountCard(rewardType, rewardId);
  // render's own sync act flushes the render but no promise callback, so only a still read
  // without suspending is in the DOM afterwards.
  const shownAgain = render(
    <PackCardArt rewardType={rewardType} rewardId={rewardId} productUi={productUi} />,
  );
  expect(stillImage(shownAgain)).toHaveAttribute('src', `data:image/svg+xml,${rewardId}`);
  expect(decorationStillUrl).toHaveBeenCalledTimes(1);
  expect(reactErrors).not.toHaveBeenCalled();
}

describe('PackCardArt: an SVG still shows from one load', () => {
  it('frames', () => expectStillDrawnFromOneLoad('frame', FRAME_IDS));
  it('pets', () => expectStillDrawnFromOneLoad('roleRevealEffect', PET_IDS));
});

describe('PackCardArt: a new card for a still already shown draws without suspending', () => {
  it('frames', () => expectShownAgainWithoutSuspending('frame', FRAME_IDS));
  it('pets', () => expectShownAgainWithoutSuspending('roleRevealEffect', PET_IDS));
});
