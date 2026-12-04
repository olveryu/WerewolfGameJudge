/**
 * The pack opening's reward stills: its cards tilt in CSS 3D, where the shared Pixi
 * stage cannot follow, so stage-drawn rewards show a still instead.
 * - Seat flairs and seat entrances have no static form; each has a baked 288 px WebP (avatar on
 *   the white plate, taken at the frame its spec declares; `scripts/reward-thumbs/`).
 * - Avatar frames and seat pets are SVG artwork, drawn as a still from their own spec.
 */
import {
  type FrameId,
  type RoleRevealEffectId,
  SEAT_ANIMATION_IDS,
  SEAT_FLAIR_IDS,
} from '@game-judge/game-engine/product/rewards';

import { decorationStillUrl } from '@/scene/decorationStill';
import { loadFrameSpec } from '@/scene/frames/registry';
import { loadPetSpec } from '@/scene/pets/registry';

export type BakedRewardKind = 'seatFlair' | 'seatAnimation';

// `?no-inline`: every still stays its own file, fetched when its card shows; under Vite's 4 KB
// inline limit about a hundred would otherwise ride inside this chunk as base64.
const thumbFiles = import.meta.glob<string>('../../../../../../assets/reward-thumbs/*/*.webp', {
  eager: true,
  import: 'default',
  query: '?no-inline',
});

const BAKED_IDS: Readonly<Record<BakedRewardKind, readonly string[]>> = {
  seatFlair: SEAT_FLAIR_IDS,
  seatAnimation: SEAT_ANIMATION_IDS,
};

/** Baked still URL by kind and reward id; every catalog id must have its file. */
const THUMB_URLS: Readonly<Record<BakedRewardKind, ReadonlyMap<string, string>>> = (() => {
  const byKind: Record<BakedRewardKind, Map<string, string>> = {
    seatFlair: new Map(),
    seatAnimation: new Map(),
  };
  for (const [path, url] of Object.entries(thumbFiles)) {
    const [kind, file] = path.split('/').slice(-2);
    if (kind !== 'seatFlair' && kind !== 'seatAnimation') {
      throw new Error(
        `[FAIL-FAST] Reward still ${path} sits outside seatFlair/ and seatAnimation/`,
      );
    }
    if (file === undefined) throw new Error(`[FAIL-FAST] Reward still path ${path} has no file`);
    byKind[kind].set(file.slice(0, -'.webp'.length), url);
  }
  for (const kind of ['seatFlair', 'seatAnimation'] as const) {
    for (const id of BAKED_IDS[kind]) {
      if (!byKind[kind].has(id)) {
        throw new Error(`[FAIL-FAST] Missing reward still assets/reward-thumbs/${kind}/${id}.webp`);
      }
    }
  }
  return byKind;
})();

/** The baked still of a seat flair or seat entrance. */
export function getBakedRewardStillUrl(kind: BakedRewardKind, id: string): string {
  const url = THUMB_URLS[kind].get(id);
  if (url === undefined) throw new Error(`[FAIL-FAST] No ${kind} still for "${id}"`);
  return url;
}

/** Every baked still's reward id, by kind (for the coverage test). */
export function bakedRewardStillIds(kind: BakedRewardKind): readonly string[] {
  return [...THUMB_URLS[kind].keys()];
}

/** The still's side in px; the card's art window is about 140 CSS px, drawn at 2× on phones. */
const SVG_STILL_SIZE = 280;

const svgStills = new Map<string, Promise<string>>();

function cachedStill(key: string, build: () => Promise<string>): Promise<string> {
  let still = svgStills.get(key);
  if (still === undefined) {
    still = build();
    svgStills.set(key, still);
  }
  return still;
}

/** The SVG still of an avatar frame (drawn on the frame box: the avatar plus its overflow). */
export function loadFrameStillUrl(id: FrameId): Promise<string> {
  return cachedStill(`frame:${id}`, async () =>
    decorationStillUrl(await loadFrameSpec(id), SVG_STILL_SIZE),
  );
}

/** The SVG still of a role reveal effect's seat pet. */
export function loadPetStillUrl(id: RoleRevealEffectId): Promise<string> {
  return cachedStill(`pet:${id}`, async () =>
    decorationStillUrl(await loadPetSpec(id), SVG_STILL_SIZE),
  );
}
