/**
 * The pack's tear (prototype v4, user 2026-12-04 13:04): the bag's outline with crimped top and
 * bottom edges, and, for a tear progress `p` (0 → 1, left to right), the torn bag, the strip
 * lifting at the tear's tip, the slit between the bag's two sides and its warm leak. Pure
 * geometry in the pack's own px, written by `PackReveal` into custom properties and SVG points.
 */

const TEETH = 26;
const RAG_POINTS = 64;
/** The rag's shape is fixed (one seed): a pack tears the same way wherever it is torn to. */
const RAG_SEED = 7;

type Point = readonly [number, number];

/** mulberry32: a small seeded generator, for the fixed rag. */
function seeded(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface PackGeometry {
  readonly width: number;
  readonly height: number;
  /** The seal's depth: where the torn top edge runs. */
  readonly seal: number;
  readonly teethY: (x: number) => number;
  readonly ragY: (x: number) => number;
  readonly sideRight: readonly Point[];
  readonly sideLeft: readonly Point[];
  readonly bottom: readonly Point[];
}

/** The bag's outline for a `width × height` pack. */
export function packGeometry(width: number, height: number): PackGeometry {
  const tooth = height * 0.016;
  const crimp = height * 0.066;
  const seal = height * 0.12;
  const random = seeded(RAG_SEED);
  const rag: number[] = [];
  for (let index = 0; index <= RAG_POINTS; index++) {
    const spike = random() < 0.18 ? (random() - 0.5) * 7 : 0;
    rag.push((random() - 0.5) * 3.2 + spike + Math.sin(index * 0.7) * 0.8);
  }
  const teethY = (x: number): number => {
    const f = (x / width) * TEETH;
    const index = Math.floor(f);
    const t = f - index;
    const y0 = index % 2 ? tooth : 0;
    const y1 = (index + 1) % 2 ? tooth : 0;
    return y0 + (y1 - y0) * t;
  };
  const ragAt = (index: number): number => {
    const value = rag[Math.min(index, RAG_POINTS)];
    if (value === undefined) throw new Error(`[FAIL-FAST] Rag has no point ${index}`);
    return value;
  };
  const ragY = (x: number): number => {
    const f = Math.min(Math.max(x / width, 0), 1) * RAG_POINTS;
    const index = Math.floor(f);
    const t = f - index;
    const a = ragAt(index);
    return seal + a + (ragAt(index + 1) - a) * t;
  };
  const sideRight: Point[] = [
    [width, crimp],
    [width * 0.974, height * 0.14],
    [width * 0.968, height * 0.5],
    [width * 0.974, height * 0.86],
    [width, height - crimp],
  ];
  const sideLeft: Point[] = sideRight.map(([x, y]): Point => [width - x, y]).reverse();
  const bottom: Point[] = [];
  for (let index = TEETH; index >= 0; index--) {
    bottom.push([(index / TEETH) * width, height - (index % 2 ? tooth : 0)]);
  }
  return { width, height, seal, teethY, ragY, sideRight, sideLeft, bottom };
}

function ragPoints(geometry: PackGeometry, x0: number, x1: number): Point[] {
  const step = geometry.width / RAG_POINTS;
  const points: Point[] = [[x0, geometry.ragY(x0)]];
  for (let x = Math.ceil(x0 / step) * step; x < x1; x += step) {
    if (x > x0) points.push([x, geometry.ragY(x)]);
  }
  points.push([x1, geometry.ragY(x1)]);
  return points;
}

function teethPoints(geometry: PackGeometry, x0: number, x1: number): Point[] {
  const step = geometry.width / TEETH;
  const points: Point[] = [[x0, geometry.teethY(x0)]];
  for (let x = Math.ceil(x0 / step) * step; x < x1; x += step) {
    if (x > x0 + 0.5) points.push([x, geometry.teethY(x)]);
  }
  points.push([x1, geometry.teethY(x1)]);
  return points;
}

const polygon = (points: readonly Point[], unit: 'px' | '%' = 'px'): string =>
  `polygon(${points.map(([x, y]) => `${x.toFixed(1)}${unit} ${y.toFixed(1)}${unit}`).join(',')})`;
const svgPoints = (points: readonly Point[]): string =>
  points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

/** The untouched outline scales with both the stack and the opening until the first drag. */
export const SEALED_PACK_CLIP = (() => {
  const geometry = packGeometry(100, 100);
  return polygon(
    [
      ...teethPoints(geometry, 0, geometry.width),
      ...geometry.sideRight,
      ...geometry.bottom,
      ...geometry.sideLeft,
    ],
    '%',
  );
})();

/** Everything the tear draws at progress `p`; `strip` is null before the tear starts. */
export interface TearFrame {
  /** The bag's clip-path: a rag where torn, crimped teeth where not. */
  readonly bag: string;
  readonly strip: {
    /** The strip's clip-path: the torn length of the seal. */
    readonly clip: string;
    /** It turns about the tear's tip, curling up as the tear runs on. */
    readonly origin: string;
    readonly transform: string;
    /** Its underside darkens as it lifts. */
    readonly brightness: number;
    /** The silver edge along its torn side (SVG points). */
    readonly edge: string;
  } | null;
  readonly slit: {
    readonly fill: string;
    readonly back: string;
    readonly front: string;
    /** The leak of warm light above the slit. */
    readonly glow: { cx: number; cy: number; rx: number; ry: number; opacity: number };
  } | null;
}

export function tearFrame(geometry: PackGeometry, p: number): TearFrame {
  const { width, seal } = geometry;
  if (p <= 0) {
    return {
      bag: SEALED_PACK_CLIP,
      strip: null,
      slit: null,
    };
  }
  const tip = p * width;
  const after = Math.min(tip + 2, width);
  const bag = polygon([
    ...ragPoints(geometry, 0, tip),
    ...(p < 1
      ? [[after, geometry.teethY(after)] as const, ...teethPoints(geometry, after, width).slice(1)]
      : []),
    ...geometry.sideRight,
    ...geometry.bottom,
    ...geometry.sideLeft.filter(([, y]) => y > seal + 6),
  ]);
  const lift = Math.min(p * 3, 1);
  const angle = 14 * lift + p * 38;
  const squeeze = Math.max(0.3, 1 - p * 0.8);
  const fold = lift * 40;
  const front = ragPoints(geometry, 0, tip);
  const gap = Math.min(p * 2.2, 1) * 6;
  const back = front.map(([x, y]): Point => [
    x,
    y - gap * Math.pow(Math.max(0, 1 - x / tip), 0.55) - 0.5,
  ]);
  return {
    bag,
    strip: {
      clip: polygon([
        ...teethPoints(geometry, 0, tip),
        [tip, geometry.ragY(tip)],
        ...[...front].reverse(),
      ]),
      origin: `${tip.toFixed(1)}px ${geometry.ragY(tip).toFixed(1)}px`,
      transform: `translateY(${(-lift * 7).toFixed(2)}px) rotate(${angle.toFixed(2)}deg) scaleX(${squeeze.toFixed(3)}) rotateX(${fold.toFixed(2)}deg)`,
      brightness: 1 - lift * 0.22,
      edge: svgPoints(front.map(([x, y]): Point => [x, y - 1.6])),
    },
    slit: {
      fill: svgPoints([...front, ...[...back].reverse()]),
      back: svgPoints(back),
      front: svgPoints(front),
      glow: {
        cx: tip * 0.5,
        cy: seal - 4,
        rx: tip * 0.55 + 10,
        ry: 14 + p * 20,
        opacity: Math.min(p * 1.6, 1) * 0.5,
      },
    },
  };
}
