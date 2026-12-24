/**
 * The card-pack surfaces' own colours (the ink-on-paper stage, the bags and the cards), published
 * as `--gacha-*` custom properties on each pack stage by `applyPackPalette`, so the CSS reads
 * variables instead of colour literals.
 */
import type { PackType } from '@game-judge/game-engine/product/rewards';

import { CARD_PAPERS } from '@/config/rarityVisual';
import { PACK_SPRING } from '@/features/gacha/pack/packEasing';
import { packStageColors } from '@/theme/colors';
import { withAlpha } from '@/theme/colorUtils';

/**
 * The pack opening's ink-on-paper stage: a dark paper ground, ivory type and a
 * gold accent for the golden pool. The stage is a full-screen scene of its own; its ground and
 * type are the theme's pack-stage colours (`packStageColors`), its primary key the seal ink
 * and its secondary keys the shared `stage-secondary` key.
 */
const PACK_INK = packStageColors.ground;
const PACK_INK_RAISED = '#3D4337';
const PACK_INK_EDGE = '#1A221E';
const PACK_IVORY = packStageColors.text;
const PACK_IVORY_MUTED = '#D9CDB6';
const PACK_GOLD = '#D9A93F';
const PACK_BLACK = '#000000';
const PACK_WHITE = '#FFFFFF';
const PACK_LIGHT = '#FFD9A0';
const PACK_EMBER = '#FFB45C';
const PACK_SLIT = ['#F7D9A6', '#C98E4E', '#2A1A0E'] as const;
const PACK_FLAP_EDGE = '#D9DCE0';
const PACK_ASH = ['#8C8375', '#B9AE99', '#5E574D', '#D6CCB8'] as const;
const PACK_FOIL = ['#6B5A3A', '#C9B38A', '#8FB3AD', '#A89CC8', '#C9A86A'] as const;

interface Paper {
  readonly stock: string;
  readonly ink: string;
}

/** A sealed pack identifies its pool, never the rarity of the rewards inside. */
export const PACK_PAPERS = {
  normal: { stock: '#BCD1BE', ink: '#1B372B', wash: '#345641', moon: '#B04431' },
  golden: { stock: '#25201D', ink: '#F4CD84', wash: '#D9AE68', moon: '#D9A651' },
} as const satisfies Record<PackType, Paper & { wash: string; moon: string }>;

/** The pack opening's colours, by custom-property name after `--gacha-`. */
const PACK_VARS: Readonly<Record<string, string>> = packVars();

function packVars(): Record<string, string> {
  const vars: Record<string, string> = {
    'pack-ink': PACK_INK,
    'pack-ink-raised': PACK_INK_RAISED,
    'pack-ink-edge': PACK_INK_EDGE,
    'pack-ivory': PACK_IVORY,
    'pack-ivory-muted': PACK_IVORY_MUTED,
    'pack-ivory-a6': withAlpha(PACK_IVORY, 0.06),
    'pack-ivory-a14': withAlpha(PACK_IVORY, 0.14),
    'pack-ivory-a28': withAlpha(PACK_IVORY, 0.28),
    'pack-ivory-a55': withAlpha(PACK_IVORY, 0.55),
    'pack-gold': PACK_GOLD,
    'pack-black-a18': withAlpha(PACK_BLACK, 0.18),
    'pack-black-a30': withAlpha(PACK_BLACK, 0.3),
    'pack-black-a45': withAlpha(PACK_BLACK, 0.45),
    'pack-black-a60': withAlpha(PACK_BLACK, 0.6),
    'pack-white-a10': withAlpha(PACK_WHITE, 0.1),
    'pack-white-a18': withAlpha(PACK_WHITE, 0.18),
    'pack-white-a34': withAlpha(PACK_WHITE, 0.34),
    'pack-white': PACK_WHITE,
    'pack-light-a0': withAlpha(PACK_LIGHT, 0),
    'pack-light-a12': withAlpha(PACK_LIGHT, 0.12),
    'pack-light-a55': withAlpha(PACK_LIGHT, 0.55),
    'pack-ember': PACK_EMBER,
    'pack-ember-a80': withAlpha(PACK_EMBER, 0.8),
    'pack-slit-1': PACK_SLIT[0],
    'pack-slit-2': PACK_SLIT[1],
    'pack-slit-3': PACK_SLIT[2],
    'pack-flap-edge-a75': withAlpha(PACK_FLAP_EDGE, 0.75),
    'card-glare-a0': withAlpha(PACK_IVORY, 0),
    'card-glare-a45': withAlpha(PACK_IVORY, 0.45),
    // The card settle's spring, sampled once in TS: a `linear()` the CSS transition reads.
    'pack-spring': PACK_SPRING,
  };
  PACK_ASH.forEach((color, index) => (vars[`pack-ash-${index + 1}`] = color));
  PACK_FOIL.forEach((color, index) => (vars[`card-foil-${index + 1}`] = color));
  for (const [pool, paper] of Object.entries(PACK_PAPERS)) {
    vars[`pack-${pool}-stock`] = paper.stock;
    vars[`pack-${pool}-ink`] = paper.ink;
    vars[`pack-${pool}-wash`] = paper.wash;
    vars[`pack-${pool}-moon`] = paper.moon;
  }
  for (const [tier, paper] of Object.entries(CARD_PAPERS)) {
    vars[`card-${tier}-stock`] = paper.stock;
    vars[`card-${tier}-ink`] = paper.ink;
  }
  return vars;
}

/**
 * Publishes the pack opening's colours and spring on `root` as `--gacha-*` custom properties.
 * Each stack, opening and summary owns its stage, including those portalled out of the page.
 */
export function applyPackPalette(root: HTMLElement): void {
  for (const [name, value] of Object.entries(PACK_VARS)) {
    root.style.setProperty(`--gacha-${name}`, value);
  }
}
