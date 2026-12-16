import { FRAME_IDS, PET_IDS, type RewardType } from '@game-judge/game-engine/product/rewards';
import { render } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';

import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import {
  type BakedRewardKind,
  getBakedRewardStillUrl,
} from '@/features/product/stills/rewardStills';

import { PackCardArt } from '../PackCardArt';

let productUi: ClientProductUi;

beforeAll(async () => {
  productUi = await loadClientProductUi();
});

function firstCatalogEntry<Id extends string>(ids: readonly Id[]): Id {
  const id = ids[0];
  if (id === undefined) throw new Error('The catalog is empty');
  return id;
}

/**
 * A card shows a stage-drawn reward's baked still in its first render: the still is a bundled
 * file, so a card dealt in the opening, or shown again in the run's summary, never waits on it.
 */
function expectBakedStillInFirstRender(
  rewardType: RewardType,
  kind: BakedRewardKind,
  rewardId: string,
): void {
  const view = render(
    <PackCardArt rewardType={rewardType} rewardId={rewardId} productUi={productUi} />,
  );
  // The still is decorative (`alt=""`), so it has no accessible role to query by.
  const art = view.container.querySelector('.pack-card-art');
  expect(art).toHaveAttribute('data-art', kind);
  expect(art?.querySelector('img')).toHaveAttribute('src', getBakedRewardStillUrl(kind, rewardId));
}

describe('PackCardArt: a stage-drawn reward shows its baked still in the first render', () => {
  it('frames', () => expectBakedStillInFirstRender('frame', 'frame', firstCatalogEntry(FRAME_IDS)));
  it('pets', () =>
    expectBakedStillInFirstRender('roleRevealEffect', 'pet', firstCatalogEntry(PET_IDS)));
});
