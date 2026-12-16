/**
 * Home's create-card illustrations: the one list (scripts/home-hero/README.md), each picture at
 * the three widths `scripts/home-hero/export.py` writes, and the pick that never repeats the
 * picture shown last.
 */

const files = import.meta.glob<string>('../../../assets/home-hero/*.webp', {
  eager: true,
  import: 'default',
});

/** Every picture, in order (`r01` … `r10`). */
export const HOME_HERO_IDS = [
  'r01',
  'r02',
  'r03',
  'r04',
  'r05',
  'r06',
  'r07',
  'r08',
  'r09',
  'r10',
] as const;

export type HomeHeroId = (typeof HOME_HERO_IDS)[number];

/** The widths each picture is exported at (px). */
const HOME_HERO_WIDTHS = [960, 1440, 1920] as const;

/** The pictures' intrinsic size (every export keeps the original's 3:2). */
export const HOME_HERO_SIZE = { width: 1920, height: 1280 } as const;

export interface HomeHeroArt {
  readonly id: HomeHeroId;
  /** The smallest width, for a browser without `srcset`. */
  readonly src: string;
  readonly srcSet: string;
}

function urlOf(id: HomeHeroId, width: number): string {
  const url = files[`../../../assets/home-hero/${id}-${width}.webp`];
  if (url === undefined) {
    throw new Error(`[FAIL-FAST] Missing Home hero asset assets/home-hero/${id}-${width}.webp`);
  }
  return url;
}

function artOf(id: HomeHeroId): HomeHeroArt {
  return {
    id,
    src: urlOf(id, HOME_HERO_WIDTHS[0]),
    srcSet: HOME_HERO_WIDTHS.map((width) => `${urlOf(id, width)} ${width}w`).join(', '),
  };
}

const ART: ReadonlyMap<HomeHeroId, HomeHeroArt> = new Map(
  HOME_HERO_IDS.map((id) => [id, artOf(id)]),
);

/** The picture for `id`. */
export function getHomeHeroArt(id: HomeHeroId): HomeHeroArt {
  const art = ART.get(id);
  if (art === undefined) throw new Error(`[FAIL-FAST] Unknown Home hero ${id}`);
  return art;
}

export function isHomeHeroId(value: string): value is HomeHeroId {
  return HOME_HERO_IDS.some((id) => id === value);
}

/**
 * One picture, uniformly among those other than `lastId` (all of them when nothing was shown yet).
 * `random` returns a number in [0, 1), as `Math.random` does.
 */
export function pickHomeHero(random: () => number, lastId: HomeHeroId | undefined): HomeHeroId {
  const candidates = HOME_HERO_IDS.filter((id) => id !== lastId);
  const picked = candidates[Math.floor(random() * candidates.length)];
  if (picked === undefined) throw new Error('[FAIL-FAST] Home hero random source left [0, 1)');
  return picked;
}
