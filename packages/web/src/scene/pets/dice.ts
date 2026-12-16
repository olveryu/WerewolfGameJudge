/** 骰灵 (roulette reveal): a dice spirit with a blinking eye and a golden sparkle. */
import type { DecorationSpec, DotSampler, LayerSampler } from '@/scene/decoration';

import { boxLayer, boxSvg, petFloat, petSvg, petUnitsToPx } from './petArt';

const FLOAT_MS = 2500;
const LOOP_MS = 3000;
const EYE_FILL = '#2d1b4e';

const LEFT_EYE = { cx: 31, cy: 23 } as const;
/** The left eye's box, in viewBox units: the 2.5-unit-radius eye and a margin. */
const LEFT_EYE_BOX_UNITS = 6;

/**
 * The left eye blinks (it never closes fully). It is a layer, not a particle dot, so the pet's
 * still (`scene/decorationStill.ts`) keeps it: a still drops dots as particles.
 */
const leftEyeSampler: LayerSampler = (t, size) => ({
  x: petUnitsToPx(LEFT_EYE.cx, size),
  y: petUnitsToPx(LEFT_EYE.cy, size),
  rotateDeg: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 0.6 + Math.sin(t * Math.PI * 2) * 0.4,
});

/** The cycle moment the eye is fully open (opacity 1), which the pet's still shows. */
const LEFT_EYE_OPEN_AT = 0.25;

const leftEyeArt = boxSvg(
  LEFT_EYE,
  LEFT_EYE_BOX_UNITS,
  `<circle cx="${LEFT_EYE.cx}" cy="${LEFT_EYE.cy}" r="2.5" fill="${EYE_FILL}"/>`,
);

const sparkleSampler: DotSampler = (t, size) => {
  const s = 0.8 + Math.sin(t * Math.PI * 4) * 0.5;
  return {
    cx: petUnitsToPx(52, size),
    cy: petUnitsToPx(16, size),
    r: petUnitsToPx(1.5 * s, size),
    opacity: 0.5 + Math.sin(t * Math.PI * 4) * 0.5,
  };
};

const bodyArt = petSvg(`
  <rect x="18" y="18" width="36" height="36" rx="6" fill="#e8e0f0" stroke="#9b8ec4" stroke-width="1.5"/>
  <circle cx="28" cy="28" r="3" fill="#4a3d6e"/>
  <circle cx="44" cy="28" r="3" fill="#4a3d6e"/>
  <circle cx="36" cy="36" r="3" fill="#4a3d6e"/>
  <circle cx="28" cy="44" r="3" fill="#4a3d6e"/>
  <circle cx="44" cy="44" r="3" fill="#4a3d6e"/>`);

const faceArt = petSvg(`
  <ellipse cx="41" cy="23" rx="2" ry="2.5" fill="${EYE_FILL}"/>
  <path d="M33 26 Q36 28.5 39 26" stroke="${EYE_FILL}" stroke-width="1" fill="none" stroke-linecap="round"/>`);

export const dicePet: DecorationSpec = {
  id: 'roulette',
  anchor: 'pet',
  nodes: [
    petFloat(FLOAT_MS, [
      { kind: 'svg', art: bodyArt },
      {
        ...boxLayer(leftEyeSampler, LOOP_MS, LEFT_EYE_BOX_UNITS, leftEyeArt),
        stillAt: LEFT_EYE_OPEN_AT,
      },
      { kind: 'svg', art: faceArt },
      { kind: 'dot', sample: sparkleSampler, durationMs: LOOP_MS, color: '#ffd700' },
    ]),
  ],
};
