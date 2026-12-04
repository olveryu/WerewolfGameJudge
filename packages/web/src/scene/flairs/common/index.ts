/**
 * Generated seat flairs: 10 common patterns × 10 colours and 5 rare patterns × 10 colours, keyed
 * `${prefix}${Colour}` like the reward catalog (e.g. `pulseRed`, `auroraTeal`).
 */
import type { FlairSpec } from '../flairSpec';

import {
  breatheTemplate,
  driftTemplate,
  type FlairTemplate,
  flickerTemplate,
  floatTemplate,
  glowTemplate,
  orbitTemplate,
  pulseTemplate,
  rippleTemplate,
  sparkleTemplate,
  waveTemplate,
} from './commonPatterns';
import { FLAIR_PALETTE, FLAIR_PALETTE_KEYS } from './palette';
import {
  auroraTemplate,
  cascadeTemplate,
  constellationTemplate,
  fireflyTemplate,
  vortexTemplate,
} from './rarePatterns';

/**
 * `thumbFraction`: where in the loop the reward card's baked still is taken, declared only where
 * `FLAIR_THUMB_FRACTION` (half the loop) lands after the effect has faded (2026-12-04 candidates).
 */
const PATTERNS: readonly { prefix: string; template: FlairTemplate; thumbFraction?: number }[] = [
  { prefix: 'pulse', template: pulseTemplate, thumbFraction: 0.4 },
  { prefix: 'glow', template: glowTemplate },
  { prefix: 'sparkle', template: sparkleTemplate },
  { prefix: 'breathe', template: breatheTemplate, thumbFraction: 0.4 },
  { prefix: 'float', template: floatTemplate },
  { prefix: 'ripple', template: rippleTemplate },
  { prefix: 'orbit', template: orbitTemplate },
  { prefix: 'flicker', template: flickerTemplate, thumbFraction: 0.35 },
  { prefix: 'drift', template: driftTemplate },
  { prefix: 'wave', template: waveTemplate },
  { prefix: 'cascade', template: cascadeTemplate },
  { prefix: 'vortex', template: vortexTemplate },
  { prefix: 'constellation', template: constellationTemplate },
  { prefix: 'aurora', template: auroraTemplate },
  { prefix: 'firefly', template: fireflyTemplate },
];

/** The 150 generated flair specs, keyed by flair id. */
export const GENERATED_FLAIR_SPECS: ReadonlyMap<string, FlairSpec> = new Map(
  PATTERNS.flatMap(({ prefix, template, thumbFraction }) =>
    FLAIR_PALETTE_KEYS.map((colorKey) => {
      const id = `${prefix}${colorKey[0]!.toUpperCase()}${colorKey.slice(1)}`;
      const spec: FlairSpec = { id, nodes: template(FLAIR_PALETTE[colorKey]) };
      if (thumbFraction !== undefined) spec.thumbFraction = thumbFraction;
      return [id, spec] as const;
    }),
  ),
);
