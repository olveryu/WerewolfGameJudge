/** Eternal-night collection artwork palette and timing; no game state or IO. */
export const MYTHIC_COLORS = {
  silver: '#DCE5DA',
  pearl: '#F4F4E4',
  metal: '#708E82',
  obsidian: '#152622',
  crimson: '#C73D5C',
  enamel: '#951C3C',
  crystal: '#EC6B82',
  highlight: '#FFC2CA',
} as const;

export const MYTHIC_ENTRY_DURATION = 2800;

/** Collection-owned artwork tokens, shared by cosmetic renderers only. */
export const MYTHIC_COLLECTION_COLORS = {
  astral: {
    primary: '#47D9C0',
    secondary: '#E9B85F',
    pearl: '#FFF3D4',
    dark: '#173C3E',
    ink: '#137B78',
  },
  ocean: {
    primary: '#38C8EC',
    secondary: '#FF836F',
    pearl: '#F0FFFA',
    dark: '#123E54',
    ink: '#186E98',
  },
  ink: {
    primary: '#B3D1BE',
    secondary: '#DF513F',
    pearl: '#F5F5E8',
    dark: '#173D34',
    ink: '#AE392F',
  },
} as const;

export type MythicCollection = keyof typeof MYTHIC_COLLECTION_COLORS;

/**
 * The ink collection (`mythic-six/design.md` §9–§12): fourteen six-piece sets whose frame, flair,
 * pet and entrance are painted bitmaps (their glow colour is baked into the frame's halo). Per
 * set, the colours its drawn parts take from the approved sample sheets: `light` the frame's glow
 * points, `ring` the entrance's light rings; for the newer sets `name` the name style's
 * gradient (deep, mid, highlight), `stroke` its outline and `glow` its halo.
 */
export const INK_COLLECTION_COLORS = {
  moonWolfSire: {
    light: '#FFCE78',
    ring: '#DCE5F8',
    name: ['#8EA3CF', '#DCE5F8', '#F4C77A'],
    stroke: '#1E2532',
    glow: '#B6C8F0',
  },
  soulFerrier: {
    light: '#9AF0FF',
    ring: '#9AF0FF',
    name: ['#8E1C1A', '#D3302C', '#FFD9D2'],
    stroke: '#17151C',
    glow: '#9AF0FF',
  },
  duatJudge: {
    light: '#FFE296',
    ring: '#E2B04A',
    name: ['#B8862E', '#F3D58A', '#FFF4D0'],
    stroke: '#27459C',
    glow: '#E2B04A',
  },
  candleMoth: {
    light: '#FFDC8C',
    ring: '#F3C766',
    name: ['#B8973E', '#F3C766', '#FFF3CF'],
    stroke: '#2A2433',
    glow: '#F3C766',
  },
  puppetMaster: {
    light: '#FFE2A0',
    ring: '#F2E8D5',
    name: ['#E8D9B8', '#F2E8D5', '#C99A4E'],
    stroke: '#A8243A',
    glow: '#F2E8D5',
  },
  belltowerWarden: {
    light: '#F5EFE2',
    ring: '#F5EFE2',
    name: ['#9FC2B2', '#F5EFE2', '#6B9A87'],
    stroke: '#232A52',
    glow: '#F5EFE2',
  },
  plagueDoctor: {
    light: '#C8DC6E',
    ring: '#A6B94A',
    name: ['#D9D2BC', '#EAE3CF', '#A6B94A'],
    stroke: '#1B1B18',
    glow: '#A6B94A',
  },
  antlerKing: {
    light: '#FFBE78',
    ring: '#EFE7DA',
    name: ['#A8461C', '#D9692F', '#F6C9A0'],
    stroke: '#1E2A22',
    glow: '#D9692F',
  },
  nightSovereign: {
    light: '#FFC2CA',
    ring: '#DCE5DA',
  },
  fateWeaver: {
    light: '#FFE296',
    ring: '#E9B85F',
  },
  tidePriestess: {
    light: '#F0FFFA',
    ring: '#F0FFFA',
  },
  auroraWayfarer: {
    light: '#A2EACF',
    ring: '#A2EACF',
    name: ['#264676', '#82BFD4', '#B7F4DF'],
    stroke: '#17263F',
    glow: '#89C7CB',
  },
  emberforgedSmith: {
    light: '#FFBC61',
    ring: '#FF994D',
    name: ['#62635F', '#DA844C', '#FFD78B'],
    stroke: '#211B19',
    glow: '#E67B3B',
  },
  inkImmortal: {
    light: '#DF513F',
    ring: '#B3D1BE',
  },
} as const;

export type InkSetId = keyof typeof INK_COLLECTION_COLORS;

/** The new sets, whose name styles draw in the set's own colours (the old four keep theirs). */
export type InkNamedSetId = {
  [K in InkSetId]: (typeof INK_COLLECTION_COLORS)[K] extends { name: unknown } ? K : never;
}[InkSetId];
