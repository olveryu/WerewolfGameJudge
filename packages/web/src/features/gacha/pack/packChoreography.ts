/**
 * The pack opening's timeline, spring and card layout (approved prototype v4): one
 * source for every script-timed duration of the opening, read by `PackReveal` and its tests.
 */
import type { Rarity } from '@game-judge/game-engine/product/rewards';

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

/** Damped spring (ζ 0.42, about 20% overshoot) sampled into a CSS `linear()` easing. */
function springEasing(zeta = 0.42, points = 40): string {
  const omega = 2 * Math.PI * 1.55;
  const damped = omega * Math.sqrt(1 - zeta * zeta);
  const stops: string[] = [];
  for (let index = 0; index <= points; index++) {
    const t = index / points;
    const x =
      1 -
      Math.exp(-zeta * omega * t) *
        (Math.cos(damped * t) + ((zeta * omega) / damped) * Math.sin(damped * t));
    stops.push(index === points ? '1' : x.toFixed(3));
  }
  return `linear(${stops.join(',')})`;
}

export const PACK_SPRING = springEasing();
export const PACK_EASE_OUT = 'cubic-bezier(.22,1,.36,1)';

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
  /** The cards' size against a full pack's (1 except for a legacy replay's larger draw). */
  readonly scale: number;
}

/**
 * Layouts by card count. Five is the reference's staggered 2-1-2 with the highest card in the
 * middle. Fewer cards (the last few tickets) keep the same reading order without overlap: two
 * side by side, three as two over one, four as two over two; the highest card always takes the
 * last slot and lands last.
 */
const PACK_LAYOUTS: Readonly<Record<number, PackLayout>> = {
  2: {
    slots: [
      { x: -0.52, y: 0, rot: -2.4 },
      { x: 0.52, y: 0, rot: 2.6 },
    ],
    top: 1,
    scale: 1,
  },
  3: {
    slots: [
      { x: -0.52, y: -0.52, rot: -3.2 },
      { x: 0.52, y: -0.54, rot: 3.4 },
      { x: 0, y: 0.5, rot: 0.4 },
    ],
    top: 2,
    scale: 1,
  },
  4: {
    slots: [
      { x: -0.52, y: -0.52, rot: -3.2 },
      { x: 0.52, y: -0.54, rot: 3.4 },
      { x: -0.52, y: 0.52, rot: -2.4 },
      { x: 0.52, y: 0.5, rot: 2.6 },
    ],
    top: 3,
    scale: 1,
  },
  5: {
    slots: [
      { x: -0.5, y: -0.84, rot: -3.2 },
      { x: 0.5, y: -0.9, rot: 3.4 },
      { x: 0, y: -0.02, rot: 0.4 },
      { x: -0.49, y: 0.78, rot: -2.4 },
      { x: 0.5, y: 0.76, rot: 2.6 },
    ],
    top: 2,
    scale: 1,
  },
};

/** The most cards a replayed legacy draw holds (phase 1 still accepts the old ten-draw). */
const LEGACY_MAX_CARDS = 10;
/** A legacy draw's cards, shrunk to fit two columns on a phone. */
const LEGACY_CARD_SCALE = 0.5;

/**
 * A draw of more than a full pack only comes from replaying a pending ten-draw an older client
 * left (phase 1): its cards sit in two columns at half size, the last slot on top.
 */
function legacyLayout(count: number): PackLayout {
  const rows = Math.ceil(count / 2);
  const slots = Array.from({ length: count }, (_, index): PackSlot => {
    const row = Math.floor(index / 2);
    const alone = index === count - 1 && count % 2 === 1;
    return {
      x: alone ? 0 : index % 2 === 0 ? -0.53 : 0.53,
      y: (row - (rows - 1) / 2) * 1.06,
      rot: 0,
    };
  });
  return { slots, top: count - 1, scale: LEGACY_CARD_SCALE };
}

function layoutFor(count: number): PackLayout {
  const layout = PACK_LAYOUTS[count];
  if (layout !== undefined) return layout;
  if (count > 5 && count <= LEGACY_MAX_CARDS) return legacyLayout(count);
  throw new Error(`[FAIL-FAST] No pack layout for ${count} cards`);
}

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
  /** The cards' size against a full pack's. */
  readonly scale: number;
}

/** Where each of `rarities` lands: lowest cards first into the free slots, the highest on top. */
export function placeCards(rarities: readonly Rarity[]): PackPlacement {
  const layout = layoutFor(rarities.length);
  const order = dealOrder(rarities);
  const top = order[order.length - 1];
  if (top === undefined) throw new Error('[FAIL-FAST] A pack holds at least two cards');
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
  return { slots, layers, order, top, scale: layout.scale };
}
