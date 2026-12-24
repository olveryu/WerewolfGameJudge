import { RARITIES, REWARD_POOL, SHARD_VALUES } from '@game-judge/game-engine/product/rewards';
import { Suspense, use } from 'react';
import { useSearchParams } from 'react-router';

import { pickPackLook } from '@/features/gacha/pack/packLook';
import { PackReveal } from '@/features/gacha/pack/PackReveal';
import { PackSummary } from '@/features/gacha/pack/PackSummary';
import type { GachaCard, GachaOpenResponse } from '@/features/gacha/services/gachaApi';
import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import { TESTIDS } from '@/testids';

function fixedCard(rarity: (typeof RARITIES)[number], duplicate: boolean): GachaCard {
  const item = REWARD_POOL.find((reward) => reward.type === 'avatar' && reward.rarity === rarity);
  if (item === undefined) throw new Error(`[FAIL-FAST] No ${rarity} avatar in the reward pool`);
  return {
    rarity,
    rewardType: item.type,
    rewardId: item.id,
    isNew: !duplicate,
    isDuplicate: duplicate,
    isPityTriggered: false,
    shardsAwarded: duplicate ? SHARD_VALUES[rarity] : 0,
  };
}

const FIXED_CARDS = RARITIES.map((rarity) =>
  fixedCard(rarity, rarity === 'rare' || rarity === 'epic'),
);
const SUMMARY_CARDS = Array.from({ length: 3 }, (_, index) =>
  RARITIES.map((rarity) => fixedCard(rarity, index > 0)),
).flat();

/** The fixture always shows the first portrait on normal paper. */
const FIXED_LOOK = pickPackLook('normal', () => 0);

const FIXED_PACK: GachaOpenResponse = {
  packId: 'bench-pack',
  packType: 'normal',
  cards: FIXED_CARDS,
  totalShardsAwarded: FIXED_CARDS.reduce((total, card) => total + card.shardsAwarded, 0),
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
        cards={SUMMARY_CARDS}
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
