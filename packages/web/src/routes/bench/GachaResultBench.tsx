import { RARITIES, REWARD_POOL } from '@game-judge/game-engine/product/rewards';
import { Suspense, use } from 'react';

import { PackReveal } from '@/features/gacha/pack/PackReveal';
import type { DrawResultItem } from '@/features/gacha/services/gachaApi';
import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import { TESTIDS } from '@/testids';

/** Shards a duplicate awards in the fixture (any fixed number would do). */
const DUPLICATE_SHARDS = 5;

/**
 * A fixed five-draw: the first avatar of every rarity from the reward pool in its catalog order,
 * the rare one a duplicate and the epic one a pity hit. Avatars are still images, so the result
 * renders identically on every run.
 */
const FIXED_FIVE_DRAW: readonly DrawResultItem[] = RARITIES.map((rarity) => {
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

function GachaResultBenchContent() {
  const productUi = use(loadClientProductUi());
  // Shown again (`reopened`): the cards are landed, so the page is the result layout itself.
  return (
    <PackReveal
      open
      onExitComplete={() => {}}
      pool="normal"
      count={FIXED_FIVE_DRAW.length}
      results={FIXED_FIVE_DRAW}
      reopened
      productUi={productUi}
      onLanded={() => {}}
      onClose={() => {}}
    />
  );
}

/**
 * The gacha five-draw pack's result layout over fixed data, for the visual gate (`e2e/visual`): a
 * real draw's rewards are random, so the result is photographed here, Storybook-style, from a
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
