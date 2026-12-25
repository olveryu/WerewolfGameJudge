/**
 * The summary after a run of packs (plan §4.1, sample B3): the run's two best cards enlarged on
 * top, then one row per rarity, highest first, each with its thumbnails and what it brought. It
 * shows at once, with no entrance of its own.
 */
import './PackReveal.css';

import type { Rarity } from '@game-judge/game-engine/product/rewards';
import { useLayoutEffect, useRef } from 'react';

import { AppDialog } from '@/components/AppDialog';
import { Button } from '@/components/Button';
import { RARITY_ORDER, RARITY_VISUAL } from '@/config/rarityVisual';
import { applyPackPalette } from '@/features/gacha/gachaPalette';
import type { GachaCard } from '@/features/gacha/services/gachaApi';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { getRewardDisplayName } from '@/features/product/model/rewardDisplayName';
import { TESTIDS } from '@/testids';

import { cardLabel, PackCardFace } from './PackCard';
import { PackCardArt } from './PackCardArt';

/** The enlarged cards on top: the run's best, at most two. */
const FEATURED_MAX = 2;
/** Thumbnails a rarity row shows before folding the rest into 「+n」. */
const ROW_THUMBS_MAX = 5;
/** The two enlarged cards lie side by side, tilted apart (sample B3). */
const FEATURED_SLOTS = [
  { side: 'left', rot: -3 },
  { side: 'right', rot: 3 },
] as const;
const SINGLE_SLOT = { side: 'centre', rot: 0 } as const;

interface RarityRow {
  readonly rarity: Rarity;
  readonly cards: readonly GachaCard[];
  readonly newCount: number;
  readonly shards: number;
}

/** The cards best first (rarity, then dealing order), split into the featured and the rows. */
export function summarize(cards: readonly GachaCard[]): {
  readonly featured: readonly GachaCard[];
  readonly rows: readonly RarityRow[];
} {
  if (cards.length === 0) throw new Error('[FAIL-FAST] A pack summary needs at least one card');
  const ranked = RARITY_ORDER.flatMap((rarity) => cards.filter((card) => card.rarity === rarity));
  const featured = ranked.slice(0, FEATURED_MAX);
  const rest = ranked.slice(FEATURED_MAX);
  const rows = RARITY_ORDER.flatMap((rarity): RarityRow[] => {
    const inRow = rest.filter((card) => card.rarity === rarity);
    if (inRow.length === 0) return [];
    return [
      {
        rarity,
        cards: inRow,
        newCount: inRow.filter((card) => card.isNew).length,
        shards: inRow.reduce((sum, card) => sum + card.shardsAwarded, 0),
      },
    ];
  });
  return { featured, rows };
}

interface PackSummaryProps {
  readonly open: boolean;
  readonly onExitComplete: () => void;
  /** 「3 包 · 15 张」, or the replayed draw's own heading. */
  readonly title: string;
  readonly cards: readonly GachaCard[];
  readonly productUi: ClientProductUi;
  /** 收下, or a close. */
  readonly onTake: () => void;
  /** 去装扮. */
  readonly onDress: () => void;
}

export function PackSummary({
  open,
  onExitComplete,
  title,
  cards,
  productUi,
  onTake,
  onDress,
}: PackSummaryProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const takeRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (stageRef.current === null) throw new Error('[FAIL-FAST] Pack summary is not mounted');
    applyPackPalette(stageRef.current);
  }, []);

  const { featured, rows } = summarize(cards);
  const newCount = cards.filter((card) => card.isNew).length;
  const shards = cards.reduce((sum, card) => sum + card.shardsAwarded, 0);
  const nameOf = (card: GachaCard): string =>
    getRewardDisplayName(productUi, card.rewardType, card.rewardId);
  const slots = featured.length === 1 ? [SINGLE_SLOT] : FEATURED_SLOTS;

  return (
    <AppDialog.Root
      open={open}
      logName="PackSummary"
      initialFocusEl={() => takeRef.current}
      onOpenChange={(details) => {
        if (!details.open) onTake();
      }}
      onExitComplete={onExitComplete}
      closeOnInteractOutside={false}
      lazyMount
      unmountOnExit
    >
      <AppDialog.Portal>
        <AppDialog.Positioner placement="fill">
          <AppDialog.Content className="pack-reveal" data-testid={TESTIDS.gachaPackSummary}>
            <div ref={stageRef} className="pack-stage">
              <div
                role="group"
                className="pack-summary"
                data-testid={TESTIDS.gachaResults}
                aria-label="本次开包汇总"
                tabIndex={0}
              >
                <header className="pack-summary-head">
                  <AppDialog.Title className="pack-summary-title">{title}</AppDialog.Title>
                  <p className="pack-summary-sub">
                    新获得 <strong>{newCount}</strong> 件 · 碎片 <strong>+{shards}</strong>
                  </p>
                </header>
                <div className="pack-cards">
                  {featured.map((card, index) => {
                    const slot = slots[index];
                    if (slot === undefined)
                      throw new Error(`[FAIL-FAST] Card ${index} has no slot`);
                    const name = nameOf(card);
                    return (
                      <div
                        key={`${card.rewardType}:${card.rewardId}:${index}`}
                        className="pack-card"
                        data-rarity={card.rarity}
                        data-landed
                        data-dragging="false"
                        data-side={slot.side}
                        role="img"
                        aria-label={cardLabel(card, name)}
                        style={{
                          '--slot-rot': String(slot.rot),
                          '--card-layer': String(index + 1),
                          '--card-index': String(index),
                        }}
                      >
                        <PackCardFace item={card} name={name} productUi={productUi} />
                      </div>
                    );
                  })}
                </div>
                <ul className="pack-summary-rows">
                  {rows.map((row) => {
                    const label = RARITY_VISUAL[row.rarity].label;
                    const folded = row.cards.length - ROW_THUMBS_MAX;
                    return (
                      <li key={row.rarity} className="pack-summary-row" data-rarity={row.rarity}>
                        <span className="pack-summary-rarity">
                          {label} {row.cards.length}
                        </span>
                        <span className="pack-summary-thumbs">
                          {row.cards.slice(0, ROW_THUMBS_MAX).map((card, index) => (
                            <span
                              key={`${card.rewardType}:${card.rewardId}:${index}`}
                              className="pack-mini"
                              data-art={card.rewardType}
                              data-rarity={card.rarity}
                              role="img"
                              aria-label={cardLabel(card, nameOf(card))}
                            >
                              <PackCardArt
                                rewardType={card.rewardType}
                                rewardId={card.rewardId}
                                productUi={productUi}
                              />
                              {/* The label already says 新获得; the corner dot only marks it, leaving the art clear. */}
                              {card.isNew && <span className="pack-mini-new" aria-hidden />}
                            </span>
                          ))}
                          {folded > 0 && <span className="pack-summary-more">+{folded}</span>}
                        </span>
                        <span className="pack-summary-note reading-tags">
                          {row.newCount > 0 && <span>新 {row.newCount}</span>}
                          {row.shards > 0 && <span>碎片 +{row.shards}</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
              <div className="pack-key" data-testid={TESTIDS.gachaActions}>
                <Button
                  autoFocus
                  ref={takeRef}
                  variant="stage-primary"
                  data-brush="fill"
                  size="lg"
                  fullWidth
                  onClick={onTake}
                >
                  收下
                </Button>
                <Button size="lg" fullWidth variant="stage-secondary" data-brush onClick={onDress}>
                  去装扮
                </Button>
              </div>
            </div>
          </AppDialog.Content>
        </AppDialog.Positioner>
      </AppDialog.Portal>
    </AppDialog.Root>
  );
}
