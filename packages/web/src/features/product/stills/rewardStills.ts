/**
 * Reward stills: stage-drawn rewards (frames, seat flairs, seat entrances, seat pets) as baked
 * 288 px WebP files, for every surface the shared Pixi stage cannot follow or should not draw:
 * pack cards that tilt in CSS 3D and the collection grids that scroll (`RewardStill`). Each is a
 * plain file, so a grid's images load as their cells near the screen and the browser caches them.
 * - Seat flairs and seat entrances: the preview tile (avatar on the white plate) at the frame its
 *   spec declares, with room past the tile.
 * - Avatar frames: the frame box (the avatar plus its overflow), the opening clear, so a surface
 *   lays its own avatar beneath. Seat pets: the pet's artwork. Both from their spec's SVG still.
 * `scripts/reward-thumbs/` bakes them; `rewardStillFrame.ts` is what each is taken from.
 */
import {
  FRAME_IDS,
  PET_IDS,
  SEAT_ANIMATION_IDS,
  SEAT_FLAIR_IDS,
} from '@game-judge/game-engine/product/rewards';

export type BakedRewardKind = 'frame' | 'seatFlair' | 'seatAnimation' | 'pet';

const BAKED_KINDS = [
  'frame',
  'seatFlair',
  'seatAnimation',
  'pet',
] as const satisfies readonly BakedRewardKind[];

function isBakedKind(value: string | undefined): value is BakedRewardKind {
  return BAKED_KINDS.some((kind) => kind === value);
}

/**
 * A seat flair's or entrance's still is the preview tile plus a quarter tile of room on each
 * side, for effects past the tile: the bake's bench lays the tile out with it
 * (`RewardThumbBench`), and `RewardStill` lets the picture bleed past the tile by it.
 */
export const BAKED_STILL_BLEED = 0.25;

// `?no-inline`: every still stays its own file, fetched when its card shows; under Vite's 4 KB
// inline limit about a hundred would otherwise ride inside this chunk as base64.
const thumbFiles = import.meta.glob<string>('../../../../../../assets/reward-thumbs/*/*.webp', {
  eager: true,
  import: 'default',
  query: '?no-inline',
});

const BAKED_IDS: Readonly<Record<BakedRewardKind, readonly string[]>> = {
  frame: FRAME_IDS,
  seatFlair: SEAT_FLAIR_IDS,
  seatAnimation: SEAT_ANIMATION_IDS,
  pet: PET_IDS,
};

/** Baked still URL by kind and reward id; every catalog id must have its file. */
const THUMB_URLS: Readonly<Record<BakedRewardKind, ReadonlyMap<string, string>>> = (() => {
  const byKind: Record<BakedRewardKind, Map<string, string>> = {
    frame: new Map(),
    seatFlair: new Map(),
    seatAnimation: new Map(),
    pet: new Map(),
  };
  for (const [path, url] of Object.entries(thumbFiles)) {
    const [kind, file] = path.split('/').slice(-2);
    if (!isBakedKind(kind)) {
      throw new Error(
        `[FAIL-FAST] Reward still ${path} is not in one of the folders ${BAKED_KINDS.join(', ')}`,
      );
    }
    if (file === undefined) throw new Error(`[FAIL-FAST] Reward still path ${path} has no file`);
    byKind[kind].set(file.slice(0, -'.webp'.length), url);
  }
  for (const kind of BAKED_KINDS) {
    for (const id of BAKED_IDS[kind]) {
      if (!byKind[kind].has(id)) {
        throw new Error(`[FAIL-FAST] Missing reward still assets/reward-thumbs/${kind}/${id}.webp`);
      }
    }
  }
  return byKind;
})();

/** The baked still of a stage-drawn reward. */
export function getBakedRewardStillUrl(kind: BakedRewardKind, id: string): string {
  const url = THUMB_URLS[kind].get(id);
  if (url === undefined) throw new Error(`[FAIL-FAST] No ${kind} still for "${id}"`);
  return url;
}

/** Every baked still's reward id, by kind (for the coverage test). */
export function bakedRewardStillIds(kind: BakedRewardKind): readonly string[] {
  return [...THUMB_URLS[kind].keys()];
}
