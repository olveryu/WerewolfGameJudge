import { RARITIES, REWARD_POOL } from '@game-judge/game-engine/product/rewards';
import { Suspense, use } from 'react';
import { useSearchParams } from 'react-router';

import { pickPackLook } from '@/features/gacha/pack/packLook';
import { PackReveal } from '@/features/gacha/pack/PackReveal';
import { PackSummary } from '@/features/gacha/pack/PackSummary';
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

/** The fixture always shows the first portrait on normal paper. */
const FIXED_LOOK = pickPackLook('normal', () => 0);

const FIXED_PACK: GachaOpenResponse = {
  packId: 'bench-pack',
  packType: 'normal',
  cards: FIXED_CARDS,
  totalShardsAwarded: DUPLICATE_SHARDS,
  remaining: { normalPacks: 0, goldenPacks: 0 },
};

function GachaResultBenchContent() {
  const [params] = useSearchParams();
  const productUi = use(loadClientProductUi());
  if (params.has('summary')) {
    return (
      <PackSummary
        open
        onExitComplete={() => {}}
        title="3 包 · 15 张"
        cards={[...FIXED_CARDS, ...FIXED_CARDS, ...FIXED_CARDS]}
        productUi={productUi}
        onTake={() => {}}
        onDress={() => {}}
      />
    );
  }
  // Shown again (`reopened`): the cards are landed, so the page is the result layout itself.
  return (
    <PackReveal
      open
      onExitComplete={() => {}}
      look={FIXED_LOOK}
      chain={{ index: 0, size: 1 }}
      pack={FIXED_PACK}
      reopened={!params.has('sealed')}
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
