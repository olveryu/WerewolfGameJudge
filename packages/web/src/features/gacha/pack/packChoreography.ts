/**
 * The pack opening's timeline, spring and card layout (approved prototype v4): one
 * source for every script-timed duration of the opening, read by `PackReveal` and its tests.
 */
import { PACK_SIZE, type Rarity } from '@game-judge/game-engine/product/rewards';

/** Opening timeline in ms, from the moment the bag opens (CI frame-by-frame of the reference). */
export const PACK_TIMELINE = {
  /** A tap's automatic tear runs `tearBase + (1 − progress) × tearSpan`. */
  tearBase: 120,
  tearSpan: 360,
  /** The torn strip flies off. */
  strip: 420,
  /** The warm light out of the slit grows and fades. */
  slitLight: 970,
  /** The stack rises out of the bag. */
  riseDelay: 80,
  rise: 460,
  /** The bag drops off screen. */
  packDropAt: 380,
  packDrop: 620,
  /** Cards are dealt one by one, lowest rarity first. */
  dealAt: 600,
  dealGap: 230,
  deal: 760,
  /** Ash starts falling. */
  ashAt: 60,
  /** The top card's one sweep of light (legendary and above): one flash, well under 3 a second. */
  glare: 700,
  /** The key's entrance when the cards land. */
  keyIn: 260,
  /** Reduced motion: the bag fades, the cards fade in place, then the cards are landed. */
  reducedPackFade: 200,
  reducedCardFade: 240,
  reducedCardDelay: 120,
  reducedLand: 360,
} as const;

/** When the last card lands, for `count` cards. */
export function dealEndMs(count: number): number {
  return PACK_TIMELINE.dealAt + (count - 1) * PACK_TIMELINE.dealGap + PACK_TIMELINE.deal;
}

/** A landing slot in card widths and heights from the stage centre, with its tilt in degrees. */
export interface PackSlot {
  readonly x: number;
  readonly y: number;
  readonly rot: number;
}

interface PackLayout {
  readonly slots: readonly PackSlot[];
  /** The slot of the highest card: it lands last, on top. */
  readonly top: number;
}

/** A pack's `PACK_SIZE` cards: the reference's staggered 2-1-2, the highest card in the middle. */
const PACK_LAYOUT: PackLayout = {
  slots: [
    { x: -0.5, y: -0.84, rot: -3.2 },
    { x: 0.5, y: -0.9, rot: 3.4 },
    { x: 0, y: -0.02, rot: 0.4 },
    { x: -0.49, y: 0.78, rot: -2.4 },
    { x: 0.5, y: 0.76, rot: 2.6 },
  ],
  top: 2,
};

/**
 * How far the landed spread reaches above and below the stage centre, in card heights: the
 * outermost slots plus half a card. The stage lays the spread out inside the room it has.
 */
export const PACK_SPREAD = {
  up: Math.max(...PACK_LAYOUT.slots.map((slot) => -slot.y)) + 0.5,
  down: Math.max(...PACK_LAYOUT.slots.map((slot) => slot.y)) + 0.5,
} as const;

const RARITY_RANK: Readonly<Record<Rarity, number>> = {
  common: 0,
  rare: 1,
  epic: 2,
  legendary: 3,
  mythic: 4,
};

export function rarityRank(rarity: Rarity): number {
  return RARITY_RANK[rarity];
}

/** Result indexes by rarity, lowest first; ties keep the server's order. The deal order. */
export function dealOrder(rarities: readonly Rarity[]): number[] {
  const ranks = rarities.map(rarityRank);
  const rankAt = (index: number): number => {
    const rank = ranks[index];
    if (rank === undefined) throw new Error(`[FAIL-FAST] No card at index ${index}`);
    return rank;
  };
  return ranks.map((_, index) => index).sort((a, b) => rankAt(a) - rankAt(b) || a - b);
}

export interface PackPlacement {
  /** Each result's landing slot, by result index. */
  readonly slots: readonly PackSlot[];
  /** Each result's stacking order once landed, by result index (the top card highest). */
  readonly layers: readonly number[];
  /** Result indexes in deal order. */
  readonly order: readonly number[];
  /** Index of the highest result (the top slot). */
  readonly top: number;
}

/** Where each of `rarities` lands: lowest cards first into the free slots, the highest on top. */
export function placeCards(rarities: readonly Rarity[]): PackPlacement {
  if (rarities.length !== PACK_SIZE) {
    throw new Error(`[FAIL-FAST] A pack holds ${PACK_SIZE} cards, got ${rarities.length}`);
  }
  const layout = PACK_LAYOUT;
  const order = dealOrder(rarities);
  const top = order[order.length - 1];
  if (top === undefined) throw new Error('[FAIL-FAST] A pack holds cards');
  const freeSlots = layout.slots.map((_, index) => index).filter((index) => index !== layout.top);
  const slotOf: number[] = [];
  order.slice(0, -1).forEach((resultIndex, rank) => {
    const slot = freeSlots[rank];
    if (slot === undefined) throw new Error('[FAIL-FAST] Pack layout has too few slots');
    slotOf[resultIndex] = slot;
  });
  slotOf[top] = layout.top;
  const slotIndexOf = (index: number): number => {
    const slot = slotOf[index];
    if (slot === undefined) throw new Error(`[FAIL-FAST] Card ${index} has no slot`);
    return slot;
  };
  const slots = rarities.map((_, index) => {
    const slot = layout.slots[slotIndexOf(index)];
    if (slot === undefined) throw new Error(`[FAIL-FAST] Card ${index} has no slot`);
    return slot;
  });
  // Lower rows stack above upper rows; the top card above all.
  const layers = rarities.map((_, index) =>
    index === top ? rarities.length + 1 : 1 + slotIndexOf(index),
  );
  return { slots, layers, order, top };
}
