/**
 * The gacha surfaces' own colours (the golden ticket and the machine's indigo), published as
 * `--gacha-*` custom properties on each gacha root (the page and every dialog, which portal out of
 * the page) so the CSS reads variables instead of colour literals.
 */
import type { CSSProperties } from 'react';

import { colors } from '@/theme/colors';
import { withAlpha } from '@/theme/colorUtils';

/** Golden ticket count and deep gold text. */
const GACHA_GOLD_DEEP = '#B8860B';
/** Golden ticket accent (icons, pity fill). */
const GACHA_GOLD = '#DAA520';
/** Golden accent near pity and the golden button border. */
const GACHA_GOLD_BRIGHT = '#FFD700';
/** Normal ticket accent. */
const GACHA_NORMAL_TINT = '#6366F1';

/**
 * The pack opening's ink-on-paper stage: a dark paper ground, ivory type and a
 * gold accent for the golden pool. The stage is a full-screen scene of its own; only its one
 * key (收下) wears the app's primary.
 */
const PACK_INK = '#16141A';
const PACK_INK_RAISED = '#24202A';
const PACK_INK_EDGE = '#0C0B0F';
const PACK_IVORY = '#F2E8D5';
const PACK_IVORY_MUTED = '#D9CDB6';
const PACK_GOLD = '#D9A93F';
const PACK_GOLD_TEXT = '#F0C75E';
const PACK_NEW_TEXT = '#A8E6BC';
const PACK_BLACK = '#000000';
const PACK_WHITE = '#FFFFFF';
const PACK_LIGHT = '#FFD9A0';
const PACK_EMBER = '#FFB45C';
const PACK_SLIT = ['#F7D9A6', '#C98E4E', '#2A1A0E'] as const;
const PACK_FLAP_EDGE = '#D9DCE0';
const PACK_ASH = ['#8C8375', '#B9AE99', '#5E574D', '#D6CCB8'] as const;
const PACK_FOIL = ['#6B5A3A', '#C9B38A', '#8FB3AD', '#A89CC8', '#C9A86A'] as const;

interface PackPalette {
  /** The bag's skin. */
  readonly skin: string;
  /** Its shadow (wordmark drop, slit edge). */
  readonly deep: string;
  /** The print's ink. */
  readonly accent: string;
  /** The moon's highlight, body and rim. */
  readonly moon: readonly [string, string, string];
}

/** The six bag colours; ivory type reads 7.3–9.8:1 and gold 5.5–7.4:1 on each. */
const PACK_PALETTES = {
  inkBlue: {
    skin: '#2C3A7A',
    deep: '#141B44',
    accent: '#C9D3FF',
    moon: ['#F4EEDD', '#D8CFB8', '#A69C86'],
  },
  wine: {
    skin: '#6E1F2E',
    deep: '#330C15',
    accent: '#FFC2CC',
    moon: ['#F6E4D8', '#DCC2B3', '#A58775'],
  },
  moss: {
    skin: '#1F4D3A',
    deep: '#0C2419',
    accent: '#BFE8D0',
    moon: ['#EEF2DE', '#CFD8BC', '#98A487'],
  },
  violet: {
    skin: '#3E2A6E',
    deep: '#1C1236',
    accent: '#DCCBFF',
    moon: ['#F1EAF6', '#D4C8E0', '#9E90AE'],
  },
  ochre: {
    skin: '#6B3F1F',
    deep: '#2F1A0B',
    accent: '#FFD9B0',
    moon: ['#F7EBD6', '#DDC9A8', '#A88E68'],
  },
  teal: {
    skin: '#1F4F5C',
    deep: '#0C2329',
    accent: '#BDE6EE',
    moon: ['#E9F3F2', '#C7DAD8', '#8EA6A4'],
  },
} as const satisfies Readonly<Record<string, PackPalette>>;

export type PackPaletteId = keyof typeof PACK_PALETTES;

/** Every bag colour, for the normal pool. */
export const NORMAL_PACK_PALETTES: readonly PackPaletteId[] = [
  'inkBlue',
  'wine',
  'moss',
  'violet',
  'ochre',
  'teal',
];
/**
 * The golden pool's bag colours: ochre under the gold frame reads as the old dark-gold pack and
 * no longer tells the pools apart (user 2026-12-04 13:44).
 */
export const GOLDEN_PACK_PALETTES: readonly PackPaletteId[] = NORMAL_PACK_PALETTES.filter(
  (id) => id !== 'ochre',
);
const GOLD_MOON = ['#FFE6A6', '#E0B154', '#A87A22'] as const;

/** A common card's colour, by the item's own colour family. */
interface CommonCardColor {
  readonly face: string;
  readonly artLight: string;
  readonly artDark: string;
  readonly edge: string;
  readonly edgeDark: string;
}

const COMMON_CARD_COLORS = {
  moss: {
    face: '#24503C',
    artLight: '#3A7259',
    artDark: '#1A3A2B',
    edge: '#3F7A5E',
    edgeDark: '#122A1F',
  },
  wine: {
    face: '#61202F',
    artLight: '#8A3446',
    artDark: '#431420',
    edge: '#8E3C4E',
    edgeDark: '#2E0C14',
  },
  indigo: {
    face: '#2B3570',
    artLight: '#424E98',
    artDark: '#1C2350',
    edge: '#4B579E',
    edgeDark: '#141A3C',
  },
  ochre: {
    face: '#6B3F22',
    artLight: '#925A33',
    artDark: '#4A2A15',
    edge: '#9A643C',
    edgeDark: '#2E1A0C',
  },
  teal: {
    face: '#1F4F59',
    artLight: '#2F717E',
    artDark: '#143740',
    edge: '#3A7A86',
    edgeDark: '#0E262C',
  },
} as const satisfies Readonly<Record<string, CommonCardColor>>;

export type CommonCardColorId = keyof typeof COMMON_CARD_COLORS;

/** The higher tiers' faces: three gradient stops, the art window's two, the edge pair. */
const TIER_CARD_COLORS = {
  rare: {
    face: ['#1E6874', '#1C4D7A', '#1E3A78'],
    art: ['#3E8FA0', '#173E5E'],
    edge: '#5FA9BA',
    edgeDark: '#0E2A3C',
  },
  epic: {
    face: ['#6A2E96', '#4A1F78', '#2E1250'],
    art: ['#8A52B8', '#33155A'],
    edge: '#A57AD4',
    edgeDark: '#1E0A36',
  },
  legendary: {
    face: ['#1E2660', '#121845', '#090C26'],
    art: ['#2E3C8E', '#0E1440'],
    edge: '#D9A83A',
    edgeDark: '#5E420E',
  },
  mythic: {
    face: ['#5A3C0C', '#7A5516', '#4A320A'],
    art: ['#6E4C12', '#9A7024'],
    edge: '#E8C15A',
    edgeDark: '#3A2604',
  },
} as const;
/** Legendary's gold caption; mythic's gold type, caption, ray glow and text plate. */
const LEGENDARY_CAPTION = '#E8C677';
const MYTHIC_TEXT = '#F7E2A8';
const MYTHIC_CAPTION = '#E9CD86';
const MYTHIC_GLOW = '#E8BE60';
const MYTHIC_ART_GLOW = '#FFDE8C';
const MYTHIC_PLATE = '#1E1404';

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
    'pack-ivory-a20': withAlpha(PACK_IVORY, 0.2),
    'pack-ivory-a28': withAlpha(PACK_IVORY, 0.28),
    'pack-ivory-a55': withAlpha(PACK_IVORY, 0.55),
    'pack-ivory-a70': withAlpha(PACK_IVORY, 0.7),
    'pack-gold': PACK_GOLD,
    'pack-gold-a35': withAlpha(PACK_GOLD, 0.35),
    'pack-gold-a40': withAlpha(PACK_GOLD, 0.4),
    'pack-gold-a62': withAlpha(PACK_GOLD, 0.62),
    'pack-gold-text': PACK_GOLD_TEXT,
    'pack-gold-text-a80': withAlpha(PACK_GOLD_TEXT, 0.8),
    'pack-new-text': PACK_NEW_TEXT,
    'pack-black-a12': withAlpha(PACK_BLACK, 0.12),
    'pack-black-a16': withAlpha(PACK_BLACK, 0.16),
    'pack-black-a18': withAlpha(PACK_BLACK, 0.18),
    'pack-black-a30': withAlpha(PACK_BLACK, 0.3),
    'pack-black-a45': withAlpha(PACK_BLACK, 0.45),
    'pack-black-a60': withAlpha(PACK_BLACK, 0.6),
    'pack-white-a10': withAlpha(PACK_WHITE, 0.1),
    'pack-white-a18': withAlpha(PACK_WHITE, 0.18),
    'pack-white-a20': withAlpha(PACK_WHITE, 0.2),
    'pack-white-a34': withAlpha(PACK_WHITE, 0.34),
    'pack-white-a60': withAlpha(PACK_WHITE, 0.6),
    'pack-white-a88': withAlpha(PACK_WHITE, 0.88),
    'pack-white': PACK_WHITE,
    'pack-light-a0': withAlpha(PACK_LIGHT, 0),
    'pack-light-a12': withAlpha(PACK_LIGHT, 0.12),
    'pack-light-a45': withAlpha(PACK_LIGHT, 0.45),
    'pack-light-a55': withAlpha(PACK_LIGHT, 0.55),
    'pack-ember': PACK_EMBER,
    'pack-ember-a80': withAlpha(PACK_EMBER, 0.8),
    'pack-slit-1': PACK_SLIT[0],
    'pack-slit-2': PACK_SLIT[1],
    'pack-slit-3': PACK_SLIT[2],
    'pack-flap-edge-a75': withAlpha(PACK_FLAP_EDGE, 0.75),
    'card-legendary-caption': LEGENDARY_CAPTION,
    'card-mythic-text': MYTHIC_TEXT,
    'card-mythic-caption': MYTHIC_CAPTION,
    'card-mythic-glow-a0': withAlpha(MYTHIC_GLOW, 0),
    'card-mythic-glow-a35': withAlpha(MYTHIC_GLOW, 0.35),
    'card-mythic-glow-a55': withAlpha(MYTHIC_GLOW, 0.55),
    'card-mythic-art-glow-a0': withAlpha(MYTHIC_ART_GLOW, 0),
    'card-mythic-art-glow-a70': withAlpha(MYTHIC_ART_GLOW, 0.7),
    'card-mythic-plate': MYTHIC_PLATE,
    'card-mythic-plate-a0': withAlpha(MYTHIC_PLATE, 0),
    'card-mythic-plate-a82': withAlpha(MYTHIC_PLATE, 0.82),
    'card-glare-a0': withAlpha(PACK_IVORY, 0),
    'card-glare-a45': withAlpha(PACK_IVORY, 0.45),
  };
  PACK_ASH.forEach((color, index) => (vars[`pack-ash-${index + 1}`] = color));
  PACK_FOIL.forEach((color, index) => (vars[`card-foil-${index + 1}`] = color));
  for (const [id, palette] of Object.entries(PACK_PALETTES)) {
    vars[`pack-${id}-skin`] = palette.skin;
    vars[`pack-${id}-deep`] = palette.deep;
    vars[`pack-${id}-accent`] = palette.accent;
    palette.moon.forEach((color, index) => (vars[`pack-${id}-moon-${index + 1}`] = color));
  }
  GOLD_MOON.forEach((color, index) => (vars[`pack-gold-moon-${index + 1}`] = color));
  for (const [id, color] of Object.entries(COMMON_CARD_COLORS)) {
    vars[`card-${id}-face`] = color.face;
    vars[`card-${id}-art-light`] = color.artLight;
    vars[`card-${id}-art-dark`] = color.artDark;
    vars[`card-${id}-edge`] = color.edge;
    vars[`card-${id}-edge-dark`] = color.edgeDark;
  }
  for (const [tier, color] of Object.entries(TIER_CARD_COLORS)) {
    color.face.forEach((stop, index) => (vars[`card-${tier}-face-${index + 1}`] = stop));
    color.art.forEach((stop, index) => (vars[`card-${tier}-art-${index + 1}`] = stop));
    vars[`card-${tier}-edge`] = color.edge;
    vars[`card-${tier}-edge-dark`] = color.edgeDark;
  }
  return vars;
}

/**
 * Publishes the pack opening's colours on `root` (the opening's own dialog, which portals out of
 * the page) as `--gacha-*` custom properties.
 */
export function applyPackPalette(root: HTMLElement): void {
  for (const [name, value] of Object.entries(PACK_VARS)) {
    root.style.setProperty(`--gacha-${name}`, value);
  }
}

function prefixed(vars: Readonly<Record<string, string>>): Record<`--${string}`, string> {
  const out: Record<`--${string}`, string> = {};
  for (const [name, value] of Object.entries(vars)) out[`--gacha-${name}`] = value;
  return out;
}

/** Inline style for a gacha root element. */
export const GACHA_PALETTE_VARS: CSSProperties = {
  ...prefixed(PACK_VARS),
  '--gacha-gold': GACHA_GOLD,
  '--gacha-gold-deep': GACHA_GOLD_DEEP,
  '--gacha-gold-bright': GACHA_GOLD_BRIGHT,
  '--gacha-gold-a15': withAlpha(GACHA_GOLD, 0.15),
  '--gacha-gold-deep-a10': withAlpha(GACHA_GOLD_DEEP, 0.1),
  '--gacha-gold-deep-a50': withAlpha(GACHA_GOLD_DEEP, 0.5),
  '--gacha-gold-bright-a40': withAlpha(GACHA_GOLD_BRIGHT, 0.4),
  '--gacha-normal-tint': GACHA_NORMAL_TINT,
  '--gacha-normal-tint-a12': withAlpha(GACHA_NORMAL_TINT, 0.12),
  '--gacha-normal-tint-a20': withAlpha(GACHA_NORMAL_TINT, 0.2),
  '--gacha-draw-normal': colors.primary,
  '--gacha-draw-normal-edge': colors.primaryDark,
  '--gacha-draw-golden': GACHA_GOLD,
  '--gacha-draw-golden-edge': GACHA_GOLD_DEEP,
  '--gacha-surface-a12': withAlpha(colors.surface, 0.12),
  '--gacha-surface-a20': withAlpha(colors.surface, 0.2),
  '--gacha-text-a4': withAlpha(colors.text, 0.04),
  '--gacha-text-a6': withAlpha(colors.text, 0.06),
  '--gacha-warning-a8': withAlpha(colors.warning, 0.08),
};
