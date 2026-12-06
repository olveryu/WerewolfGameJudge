/**
 * Ink collection entrances (`scene/inkCollection.ts`), as on the approved sample sheets: the
 * avatar sits dark under the set's ink shadow, which then slides away sideways or swells and
 * fades; the avatar brightens back and two light rings break outward. 2.8 s, clipped to the
 * tile's rounded corners.
 */
import type { SeatAnimationId } from '@game-judge/game-engine/product/rewards';

import { MYTHIC_ENTRY_DURATION } from '@/config/mythicVisual';
import { type EntranceSpec, pose } from '@/scene/entrance';
import { inkBitmap, inkColors, inkSetOfEntrance } from '@/scene/inkCollection';
import { Easing, type EasingFunction } from '@/scene/timeline';

/** CSS `ease-in` and `ease-out`, applied per keyframe segment as CSS does. */
const EASE_IN = Easing.bezier(0.42, 0, 1, 1);
const EASE_OUT = Easing.bezier(0, 0, 0.58, 1);
const LINEAR = Easing.linear;

type Stop = readonly [offset: number, value: number];

/** The value of keyframes `stops` (offsets 0–1, sorted) at progress `p`. */
function keyframes(stops: readonly Stop[], easing: EasingFunction, p: number): number {
  const first = stops[0];
  const last = stops.at(-1);
  if (first === undefined || last === undefined) throw new Error('[FAIL-FAST] Empty keyframes');
  if (p <= first[0]) return first[1];
  for (let index = 1; index < stops.length; index += 1) {
    const from = stops[index - 1];
    const to = stops[index];
    if (from !== undefined && to !== undefined && p <= to[0]) {
      const k = to[0] === from[0] ? 1 : easing((p - from[0]) / (to[0] - from[0]));
      return from[1] + (to[1] - from[1]) * k;
    }
  }
  return last[1];
}

/** The ink shadow covers 1.3 seats, centred on the seat. */
const ECLIPSE_SIZE = 1.3;
/** Avatar darkness: the sample's `brightness(.15)` while covered, back to full by 82 %. */
const DIM: readonly Stop[] = [
  [0, 0.85],
  [0.4, 0.85],
  [0.82, 0],
];
const SLIDE_SHIFT: readonly Stop[] = [
  [0, 0],
  [0.25, 0],
  [0.62, 0.62],
  [0.8, 0.95],
];
const SLIDE_OPACITY: readonly Stop[] = [
  [0, 1],
  [0.25, 1],
  [0.62, 0.9],
  [0.8, 0],
];
const SPLIT_SCALE: readonly Stop[] = [
  [0, 1],
  [0.3, 1],
  [0.65, 1.12],
  [0.82, 1.3],
];
const SPLIT_OPACITY: readonly Stop[] = [
  [0, 1],
  [0.3, 1],
  [0.65, 0.85],
  [0.82, 0],
];
/** Two rings 0.9 seats wide, centred 45 % down, the second 0.18 s later. */
const RING_SIZE = 0.9;
const RING_CENTRE_Y = 0.45;
const RING_DELAY_MS = 180;
const RING_STROKE = 2 / 64;
const RING_ALPHA = 0.9;
const RING_SCALE: readonly Stop[] = [
  [0, 0.2],
  [0.58, 0.2],
  [1, 1.5],
];
const RING_OPACITY: readonly Stop[] = [
  [0, 0],
  [0.58, 0],
  [0.62, 1],
  [1, 0],
];

/**
 * Reward-still frames where the avatar shows and the effect still does (Reward Thumbs Bake
 * candidates runs 47571880460 and 47582219652): a sliding shadow has cleared the avatar by
 * half-time; a swelling one still covers it at 0.74.
 */
const INK_SLIDE_THUMB_FRACTION = 0.5;
const INK_SPLIT_THUMB_FRACTION = 0.78;

export function inkArrival(id: SeatAnimationId): EntranceSpec {
  const set = inkSetOfEntrance(id);
  const eclipse = inkBitmap(set.id, 'eclipse');
  const { ring } = inkColors(set.id);
  const duration = MYTHIC_ENTRY_DURATION;
  const progress = (ms: number) => Math.min(1, Math.max(0, ms / duration));
  return {
    id,
    completeMs: duration,
    settleMs: duration,
    clip: 'rounded',
    // Baked still with the avatar and the shadow both in view (candidates run 47571880460): a
    // sliding shadow has uncovered half the avatar at 50%; a swelling one turns see-through
    // over it at 70%.
    thumbFraction: set.eclipse === 'slide' ? INK_SLIDE_THUMB_FRACTION : INK_SPLIT_THUMB_FRACTION,
    images: [eclipse.src],
    avatar: () => [pose({})],
    above: (context, ms, size, images) => {
      const p = progress(ms);
      const dim = keyframes(DIM, LINEAR, p);
      if (dim > 0) context.rect(0, 0, size, size).fill({ color: 0x000000, alpha: dim });

      const slide = set.eclipse === 'slide';
      const opacity = keyframes(slide ? SLIDE_OPACITY : SPLIT_OPACITY, EASE_IN, p);
      if (opacity > 0) {
        const scale = slide ? 1 : keyframes(SPLIT_SCALE, EASE_IN, p);
        const width = ECLIPSE_SIZE * size * scale;
        const height = width * eclipse.aspect;
        const shift = slide ? keyframes(SLIDE_SHIFT, EASE_IN, p) * width : 0;
        context.setFillStyle({ alpha: opacity });
        context.texture(
          images(eclipse.src),
          0xffffff,
          (size - width) / 2 + shift,
          (size - height) / 2,
          width,
          height,
        );
        context.setFillStyle({ alpha: 1 });
      }

      for (const delay of [0, RING_DELAY_MS]) {
        const q = progress(ms - delay);
        const alpha = keyframes(RING_OPACITY, EASE_OUT, q) * RING_ALPHA;
        if (alpha <= 0) continue;
        const radius = (RING_SIZE * size * keyframes(RING_SCALE, EASE_OUT, q)) / 2;
        context
          .circle(size / 2, size * RING_CENTRE_Y, radius)
          .stroke({ color: ring, width: RING_STROKE * size, alpha });
      }
    },
  };
}
