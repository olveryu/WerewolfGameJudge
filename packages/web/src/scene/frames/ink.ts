/**
 * Ink collection frames (`scene/inkCollection.ts`): the set's painted frame over its baked glow,
 * which pulses on a 7 s loop, plus glow points lit one after another. The artwork is fit to the
 * eight-unit overflow box, so it covers the whole frame square.
 */
import type { FrameId } from '@game-judge/game-engine/product/rewards';

import type {
  DecorationNode,
  DecorationSpec,
  DotSampler,
  ImageArt,
  LayerSampler,
} from '@/scene/decoration';
import { inkBitmap, inkColors, inkSetOfFrame } from '@/scene/inkCollection';

import { FRAME_VIEWBOX_SIZE, frameUnitsToPx } from './frameBox';

/** One glow pulse and one round of the glow points. */
const LOOP_MS = 7000;
/** Peak opacity of the glow halo. */
const GLOW_PEAK = 0.9;
/** A glow point's diameter in viewBox units (10 % of the avatar side). */
const LIGHT_DIAMETER = 10;

/** The loop moment the glow is brightest: `pulse` peaks at the half. */
const GLOW_PEAK_AT = 0.5;
/** `0 → 1 → 0` over the loop, eased at both ends. */
const pulse = (t: number) => Math.sin(t * Math.PI) ** 2;

const glowSampler: LayerSampler = (t, size) => ({
  x: size / 2,
  y: size / 2,
  rotateDeg: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: pulse(t) * GLOW_PEAK,
});

/** Brightness and scale of one glow point over its own phase: a flash at 8 %, out by 22 %. */
function lightAt(t: number): { opacity: number; scale: number } {
  if (t < 0.08) {
    const k = t / 0.08;
    return { opacity: 0.05 + 0.95 * k, scale: 0.7 + 0.45 * k };
  }
  if (t < 0.22) {
    const k = (t - 0.08) / 0.14;
    return { opacity: 1 - 0.85 * k, scale: 1.15 - 0.25 * k };
  }
  const k = (t - 0.22) / 0.78;
  return { opacity: 0.15 - 0.1 * k, scale: 0.9 - 0.2 * k };
}

const covering =
  (src: string): ImageArt =>
  (size) => ({ width: size, height: size, src });

export function inkFrame(id: FrameId): DecorationSpec {
  const set = inkSetOfFrame(id);
  const colors = inkColors(set.id);
  const glow = covering(inkBitmap(set.id, 'glow').src);
  const frame = covering(inkBitmap(set.id, 'frame').src);
  const lights = set.lights.map((point): DotSampler => (t, size) => {
    const { opacity, scale } = lightAt(t);
    return {
      cx: frameUnitsToPx(point.x, size),
      cy: frameUnitsToPx(point.y, size),
      r: ((LIGHT_DIAMETER / 2) * scale * size) / FRAME_VIEWBOX_SIZE,
      opacity,
    };
  });
  const nodes: DecorationNode[] = [
    {
      kind: 'layer',
      durationMs: LOOP_MS,
      sample: glowSampler,
      // The still shows the halo at its brightest; the loop starts with it out.
      stillAt: GLOW_PEAK_AT,
      box: (size) => ({ width: size, height: size }),
      children: [{ kind: 'image', art: glow }],
    },
    { kind: 'image', art: frame },
    // A point lights `1 / n` of the loop after the one before it.
    ...lights.map((sample, index): DecorationNode => ({
      kind: 'dot',
      sample,
      durationMs: LOOP_MS,
      phase: ((lights.length - index) % lights.length) / lights.length,
      color: colors.light,
    })),
  ];
  return { id, anchor: 'avatarFrame', nodes };
}
