/**
 * Rarity papers and label inks shared by opening, collection and exchange surfaces.
 */
import type { Rarity } from '@game-judge/game-engine/product/rewards';

import { withAlpha } from '@/theme/colorUtils';

interface RarityVisual {
  /** Theme colour. */
  readonly color: string;
  /** Display label. */
  readonly label: string;
}

/** Rarity display order, highest first. */
export const RARITY_ORDER: readonly Rarity[] = ['mythic', 'legendary', 'epic', 'rare', 'common'];

/** The spread and summary share each tier's printed face. */
export const CARD_PAPERS = {
  common: { stock: '#EAD9B9', ink: '#492F22' },
  rare: { stock: '#A5C4BC', ink: '#163A35' },
  epic: { stock: '#634055', ink: '#FFF1DF' },
  legendary: { stock: '#8A382A', ink: '#FFE5A8' },
  mythic: { stock: '#27221E', ink: '#F4CB7D' },
} as const satisfies Record<Rarity, { stock: string; ink: string }>;

/** On light surfaces, use the dark half of each paper pair, never the pale metallic ink. */
export const RARITY_VISUAL: Readonly<Record<Rarity, RarityVisual>> = {
  mythic: { color: CARD_PAPERS.mythic.stock, label: '神话' },
  common: { color: CARD_PAPERS.common.ink, label: '普通' },
  rare: { color: CARD_PAPERS.rare.ink, label: '稀有' },
  epic: { color: CARD_PAPERS.epic.stock, label: '史诗' },
  legendary: { color: CARD_PAPERS.legendary.stock, label: '传说' },
};

interface RarityCellConfig {
  /** Top and bottom colours of the cell's background tint. */
  readonly gradient: readonly [string, string];
  /** Outer glow, or `undefined` when the tier has none. */
  readonly glow: string | undefined;
}

function cell(
  rarity: Rarity,
  top: number,
  bottom: number,
  glow?: { readonly blur: number; readonly alpha: number },
): RarityCellConfig {
  const { color } = RARITY_VISUAL[rarity];
  return {
    gradient: [withAlpha(color, top), withAlpha(color, bottom)],
    glow: glow && `0px 0px ${glow.blur}px ${withAlpha(color, glow.alpha)}`,
  };
}

/** Restrained grid-cell tints for rare and better; common cells get no special treatment. */
const RARITY_CELL: Readonly<Record<Exclude<Rarity, 'common'>, RarityCellConfig>> = {
  mythic: cell('mythic', 0.02, 0.08, { blur: 6, alpha: 0.1 }),
  rare: cell('rare', 0.01, 0.04),
  epic: cell('epic', 0.02, 0.06),
  legendary: cell('legendary', 0.02, 0.08, { blur: 5, alpha: 0.08 }),
};

/** The grid-cell tint of `rarity`, or `null` for common and unrated items. */
export function getRarityCellConfig(rarity: Rarity | null): RarityCellConfig | null {
  return rarity === null || rarity === 'common' ? null : RARITY_CELL[rarity];
}

/**
 * The cell's glow (mythic and legendary only), a `box-shadow` value. Rarity shows through the
 * background tint; the border is reserved for the selection state.
 */
export function getRarityGlow(rarity: Rarity | null): string | undefined {
  return getRarityCellConfig(rarity)?.glow;
}

/** A subtle rarity tint, independent of the picker’s selection mark. */
export function getRaritySelectedTint(rarity: Rarity | null): string {
  return withAlpha(RARITY_VISUAL[rarity ?? 'common'].color, 0.03);
}

/** Orders rarities highest first; unrated items count as common. */
function compareByRarity(a: Rarity | null, b: Rarity | null): number {
  return RARITY_ORDER.indexOf(a ?? 'common') - RARITY_ORDER.indexOf(b ?? 'common');
}

/** Collection order: unlocked items first, then highest rarity first. */
export function compareUnlockedThenRarity(
  a: { readonly unlocked: boolean; readonly rarity: Rarity | null },
  b: { readonly unlocked: boolean; readonly rarity: Rarity | null },
): number {
  return Number(!a.unlocked) - Number(!b.unlocked) || compareByRarity(a.rarity, b.rarity);
}
