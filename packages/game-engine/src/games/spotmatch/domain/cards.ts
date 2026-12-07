import { createSeededRng, shuffleArray } from '../../../platform/random';

/** Order of the projective plane PG(2, n) the deck is built from. */
const SPOTMATCH_PLANE_ORDER = 7;
/** Symbols on every card: the points on one line of the plane. */
export const SPOTMATCH_SYMBOLS_PER_CARD = SPOTMATCH_PLANE_ORDER + 1;
/** Distinct symbols in a deck: the points of the plane. */
export const SPOTMATCH_SYMBOL_COUNT = SPOTMATCH_PLANE_ORDER ** 2 + SPOTMATCH_PLANE_ORDER + 1;
/** First point at infinity; affine points are numbered below it. */
const POINTS_AT_INFINITY_START = SPOTMATCH_PLANE_ORDER ** 2;

/** PG(2,n): affine lines, vertical lines, and the line at infinity. */
export const SPOTMATCH_CARD_TYPES: readonly (readonly number[])[] = [
  ...Array.from({ length: SPOTMATCH_PLANE_ORDER }, (_, slope) =>
    Array.from({ length: SPOTMATCH_PLANE_ORDER }, (_, intercept) => [
      ...Array.from(
        { length: SPOTMATCH_PLANE_ORDER },
        (_, x) => x * SPOTMATCH_PLANE_ORDER + ((slope * x + intercept) % SPOTMATCH_PLANE_ORDER),
      ),
      POINTS_AT_INFINITY_START + slope,
    ]),
  ).flat(),
  ...Array.from({ length: SPOTMATCH_PLANE_ORDER }, (_, x) => [
    ...Array.from({ length: SPOTMATCH_PLANE_ORDER }, (_, y) => x * SPOTMATCH_PLANE_ORDER + y),
    POINTS_AT_INFINITY_START + SPOTMATCH_PLANE_ORDER,
  ]),
  Array.from(
    { length: SPOTMATCH_SYMBOLS_PER_CARD },
    (_, index) => POINTS_AT_INFINITY_START + index,
  ),
];

export interface SpotmatchCard {
  readonly instanceId: string;
  readonly typeId: number;
  readonly layoutSeed: number;
  readonly symbols: readonly number[];
}

export function chooseSpotmatchSymbols(seed: string): readonly number[] {
  return shuffleArray(
    Array.from({ length: 200 }, (_, index) => index),
    createSeededRng(seed),
  ).slice(0, SPOTMATCH_SYMBOL_COUNT);
}

export function createSpotmatchCard(
  roundId: string,
  serial: number,
  excluded: readonly number[],
  symbolMap: readonly number[],
  seed: string,
): SpotmatchCard {
  const rng = createSeededRng(seed);
  const candidates = SPOTMATCH_CARD_TYPES.map((_, index) => index).filter(
    (typeId) => !excluded.includes(typeId),
  );
  const typeId = candidates[Math.floor(rng() * candidates.length)];
  if (typeId === undefined) throw new Error('Spotmatch exhausted visible card types');
  const points = SPOTMATCH_CARD_TYPES[typeId];
  if (points === undefined) throw new Error('Unknown Spotmatch card type');
  return {
    instanceId: `${roundId}:card:${serial}`,
    typeId,
    layoutSeed: Math.floor(rng() * 0x7fffffff),
    symbols: points.map((point) => {
      const symbol = symbolMap[point];
      if (symbol === undefined) throw new Error('Incomplete Spotmatch symbol map');
      return symbol;
    }),
  };
}
