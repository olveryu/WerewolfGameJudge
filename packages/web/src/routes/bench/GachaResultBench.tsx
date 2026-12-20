import { RARITIES, REWARD_POOL } from '@game-judge/game-engine/product/rewards';
import { Suspense, use } from 'react';

import { PackReveal } from '@/features/gacha/pack/PackReveal';
import { pickPackLook } from '@/features/gacha/pack/packLook';
import type { GachaCard, GachaOpenResponse } from '@/features/gacha/services/gachaApi';
import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import { TESTIDS } from '@/testids';

/** Shards a duplicate awards in the fixture (any fixed number would do). */
const DUPLICATE_SHARDS = 5;

/**
 * A fixed five-card pack: the first avatar of every rarity from the reward pool in its catalog order,
 * the rare one a duplicate and the epic one a pity hit. Avatars are still images, so the result
 * renders identically on every run.
 */
const FIXED_CARDS: readonly GachaCard[] = RARITIES.map((rarity) => {
  const item = REWARD_POOL.find((reward) => reward.type === 'avatar' && reward.rarity === rarity);
  if (item === undefined) throw new Error(`[FAIL-FAST] No ${rarity} avatar in the reward pool`);
  const duplicate = rarity === 'rare';
  return {
    rarity,
    rewardType: item.type,
    rewardId: item.id,
    isNew: !duplicate,
    isDuplicate: duplicate,
    isPityTriggered: rarity === 'epic',
    shardsAwarded: duplicate ? DUPLICATE_SHARDS : 0,
  };
});

/** The bag's look in the fixture: the first portrait and palette, like the cards, fixed. */
const FIXED_LOOK = pickPackLook('normal', () => 0);

const FIXED_PACK: GachaOpenResponse = {
  packId: 'bench-pack',
  packType: 'normal',
  cards: FIXED_CARDS,
  totalShardsAwarded: DUPLICATE_SHARDS,
  remaining: { normalPacks: 0, goldenPacks: 0 },
};

function GachaResultBenchContent() {
  const productUi = use(loadClientProductUi());
  // Shown again (`reopened`): the cards are landed, so the page is the result layout itself.
  return (
    <PackReveal
      open
      onExitComplete={() => {}}
      look={FIXED_LOOK}
      chain={{ index: 0, size: 1 }}
      pack={FIXED_PACK}
      reopened
      productUi={productUi}
      onLanded={() => {}}
      onNext={() => {}}
      onTake={() => {}}
    />
  );
}

/**
 * A card pack's result layout over fixed data, for the visual gate (`e2e/visual`): a
 * real pack's rewards are random, so the result is photographed here, Storybook-style, from a
 * fixture.
 */
export function GachaResultBench() {
  return (
    <main data-testid={TESTIDS.gachaResultBenchRoot}>
      <Suspense fallback={null}>
        <GachaResultBenchContent />
      </Suspense>
    </main>
  );
}
