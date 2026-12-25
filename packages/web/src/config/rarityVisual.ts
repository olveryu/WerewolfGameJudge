/**
 * Rarity papers and label inks shared by opening, collection and exchange surfaces.
 */
import type { Rarity } from '@game-judge/game-engine/product/rewards';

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
