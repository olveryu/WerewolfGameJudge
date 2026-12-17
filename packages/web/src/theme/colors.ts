import { lighten, mix, withAlpha } from './colorUtils';

const PRIMARY = '#285F86';
const PRIMARY_DARK = '#1A405D';
/**
 * The tonal key's fill (M3 primary container): primary lightened to the 26% step, the lightest that
 * stays 1.2:1 apart from the secondary key's surfaceHover fill, under primaryDark text (7.25:1).
 */
const PRIMARY_CONTAINER = lighten(PRIMARY, 0.74);
/** M3 state layers: the on-container colour at 8% (hover) and 12% (pressed) over the container. */
const STATE_LAYER_HOVER = 0.08;
/** The pressed layer; theme/pressColors.ts derives every pressed look from it. */
export const STATE_LAYER_PRESSED = 0.12;
/** The host hand's purple, which also marks a game's second team. */
const HAND_HOST_INK = '#62488A';
const HAND_HOST_PAPER = '#EEE5F8';

/**
 * The tone that draws a side of a two-team game in its team's ink and paper (`teamA*`/`teamB*`
 * below): the one name every component's team tone uses.
 */
export type TeamTone = 'teamA' | 'teamB';

/**
 * App colour palette: cool neutrals and a restrained blue for primary actions.
 *
 * The single source for colours: `applyColorTokens` (theme/colorTokenSheet.ts) publishes it as
 * `--color-*` CSS custom properties for stylesheets, and TypeScript reads it directly where
 * colours are computed (gradients, scene tints).
 */
export const colors = {
  primary: PRIMARY,
  primaryLight: '#3B6D91',
  primaryDark: PRIMARY_DARK,
  /** The tonal (`soft`) key's fill and its hover state (pressed: the `soft` press scheme); primaryDark text. */
  primaryContainer: PRIMARY_CONTAINER,
  primaryContainerHover: mix(PRIMARY_CONTAINER, PRIMARY_DARK, STATE_LAYER_HOVER),

  background: '#EDF2F7',
  surface: '#FFFFFF',
  surfaceHover: '#E0E9F1',
  card: '#FFFFFF',

  text: '#1A3149',
  textSecondary: '#526779',
  textMuted: '#5B6E80',
  textInverse: '#FFFFFF',

  border: '#C4D2DE',
  borderLight: '#DEE7EE',
  /**
   * The unfilled part of a track a filled part moves along (a spinner's ring, a progress or timer
   * bar, a switch turned off, a bar chart's rail) and a placeholder fill. The same greys as the
   * edges, but its own role: `prefers-contrast: more` reinforces edges, and a track darkened to
   * the edge ink would lose its filled part.
   */
  track: '#C4D2DE',
  trackLight: '#DEE7EE',

  success: '#1A9A4A',
  /** Success-hued text and the fill behind white text (AA 4.5:1 on the surface; --color-success misses it). */
  successText: '#0F6E34',
  warning: '#B87D08',
  /** Warning-hued text on a warning tint (AA 4.5:1 on --color-warning-a12 over the background). */
  warningText: '#7F5605',
  error: '#D13438',
  /** Error-hued text on an error tint (AA 4.5:1 on --color-error-a10 over the background). */
  errorText: '#B42318',
  info: '#2563EB',

  /**
   * The room menu's category accents (docs/DESIGN.md「Room menu」): the icon tint of the round's
   * own entries (本局) and of the host's (主持); 手册 and 房间 take the primary, danger the error.
   * AA 4.5:1 on their own a12 tint over the surface.
   */
  categoryRound: '#0F6E34',
  categoryHost: '#62309A',

  handResourceInk: '#245D43',
  handResourcePaper: '#E0F1E7',
  handHostInk: HAND_HOST_INK,
  handHostPaper: HAND_HOST_PAPER,
  /**
   * Two-team games (Decrypto, its review): team A is the primary blue, team B the host purple.
   * Ink is the team's text and mark colour, paper its tint behind content. `teamAPaper` equals the
   * published `--color-primary-a8`.
   */
  teamAInk: PRIMARY,
  teamAPaper: withAlpha(PRIMARY, 0.08),
  teamBInk: HAND_HOST_INK,
  teamBPaper: HAND_HOST_PAPER,
  handDangerInk: '#9A2529',
  handDangerPaper: '#FCE8E8',
  handDisabledVeil: 'rgba(255, 255, 255, 0.4)',
  wolf: '#C82828',
  villager: '#1A9A4A',
  god: '#7B3FBF',
  third: '#B87D08',
  /**
   * Faction text on a faction tint where the locked faction colour misses AA (villager and third
   * reach only ~3.2:1 on their own a12 tint, wolf 4.09:1 and god 4.75:1 over the page background):
   * darker text variants, the locked colours untouched.
   */
  villagerText: '#0F6E34',
  thirdText: '#7F5605',
  wolfText: '#9E1F1F',
  godText: '#62309A',

  overlay: 'rgba(26, 49, 73, 0.6)',
  overlayLight: 'rgba(26, 49, 73, 0.25)',
} as const;

/** Illustration palette for the animated DrawGuess gifts, not UI status colors. */
export const reactionArtColors = {
  tomato: '#DC3C32',
  tomatoLight: '#F35443',
  tomatoHighlight: '#FFB19A',
  tomatoStain: '#E34432',
  tomatoSplatLight: '#F36949',
  leaf: '#30844A',
  stem: '#246A3D',
  flowerStem: '#328657',
  flowerLeaf: '#47A56B',
  petal: '#DF547D',
  petalLight: '#F394AD',
  petalParticle: '#DA4D7B',
  petalParticleLight: '#EE8CAD',
  pollen: '#F8CC55',
  pollenHighlight: '#FFE8A3',
  shell: '#E9D8B7',
  shellLight: '#FFF3DA',
  shellHighlight: '#FFFDF5',
  shellParticle: '#EAD6B0',
  white: '#FFF8DF',
  yolk: '#F5AD22',
  yolkLight: '#FFD96A',
  yolkParticle: '#F5B52F',
} as const;

function toCustomPropertyName(prefix: string, token: string): string {
  return `--${prefix}-${token.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

/**
 * The review report's own flat palette (white "verdict ticket"): flat colors only, because the
 * mini-program capture stitches bands and a gradient would seam.
 */
export const reportColors = {
  background: '#FFFFFF',
  cardBorder: '#E4E4EC',
  divider: '#ECECF2',
  text: '#17171F',
  textSecondary: '#55566B',
  /** The one auxiliary grey: AA on white (4.60:1) and still apart from textSecondary (7.17:1). */
  textMuted: '#747483',
  danger: '#D92D20',
  outMedalBg: '#FDECEA',
  outMedalBorder: '#EFA9A3',
  evilMedalBg: '#FDECEF',
  evilMedalText: '#D92D5D',
  evilMedalBorder: '#F3C2CF',
  specialMedalBg: '#ECEAFE',
  specialMedalText: '#4F46E5',
  specialMedalBorder: '#C9BFF5',
  goodMedalBg: '#E6F4EA',
  goodMedalText: '#067647',
  goodMedalBorder: '#A9D9BC',
  highlightMedalBg: '#FDF3E1',
  highlightMedalText: '#8A5A00',
  highlightMedalBorder: '#EFCF95',
  neutralMedalBg: '#F0F0F5',
  neutralMedalBorder: '#DCDCE6',
} as const;

/**
 * The identity reveal's own palette: ink and paper, the same for every role and every game so no
 * colour gives a faction away (the faction is written, never coloured). Only for the reveal's
 * dark ground: the warning and success hues are lifted there (the theme's `warning` reaches only
 * ~3.6:1 on the ink). The reveal's accent is the theme `primary`, not a copy.
 */
const REVEAL_PAPER = '#EEE7D7';
export const revealColors = {
  /** The ink: line art, the backdrop the card sits on. */
  ink: '#16191F',
  /** The paper: the sheet the ink blooms on, and the main text on the ink. */
  paper: REVEAL_PAPER,
  /**
   * An introduction's secondary keys (关闭, AI 攻略) and its variant switch on the ink, handed to the
   * shared `stage-secondary` key and segmented choice as `--stage-key-*`: the paper at 12% (20%
   * under a hover), edged at 45% (3:1 against the ink), the same recipe as the pack stage's keys.
   */
  keyFill: withAlpha(REVEAL_PAPER, 0.12),
  keyFillHover: withAlpha(REVEAL_PAPER, 0.2),
  keyEdge: withAlpha(REVEAL_PAPER, 0.45),
  /** Secondary text on the ink. */
  muted: '#B7C2CC',
  /** The "limits" section label on the ink. */
  warnText: '#D9A13A',
  /** The "win condition" trophy on the ink (an icon: 3:1). */
  winIcon: '#4CBF73',
  /** The card back's outermost ring, just lighter than the ink. */
  backRing: '#2C313B',
  /** The dealt card's frame: a diagonal from a lit edge through the dark middle to a dim edge. */
  frameLit: '#262A31',
  frameDark: '#111317',
  frameDim: '#1F2228',
  /** The shade laid over the card's scene (translucent: 10% at the top, 40% at the foot). */
  sceneShade: '#0A0A0E',
} as const;

/**
 * The card-pack opening's own palette (its full-screen ink stage), the same role as
 * `revealColors` for the identity reveal and kept apart from it: only the pack stage reads it.
 * The theme's secondary key is a light paper chip that would outweigh the stage's one primary key
 * there, so the stage's secondary key is a translucent veil of the stage's own type colour, and the
 * theme's primary focus ring (2.7:1 on the ink) gives way to the ivory type. Published as
 * `--pack-stage-*`; the pack stage root hands them to the shared `Button`'s `stage-secondary` key
 * and to its focus ring through the stage-scoped `--stage-key-*` / `--stage-focus` properties.
 */
const PACK_STAGE_TEXT = '#F2E8D5';
export const packStageColors = {
  /** The stage's ground (the pack opening's ink). */
  ground: '#16141A',
  /** Type on the stage, and the secondary key's label. */
  text: PACK_STAGE_TEXT,
  /** The secondary key's fill: the type colour at 12% over the ground. */
  keyFill: withAlpha(PACK_STAGE_TEXT, 0.12),
  /** The secondary key's fill under a hover. */
  keyFillHover: withAlpha(PACK_STAGE_TEXT, 0.2),
  /** The secondary key's edge: the type colour at 45% (3:1 against the ground). */
  keyEdge: withAlpha(PACK_STAGE_TEXT, 0.45),
  /** The focus ring on the stage: the ivory type (WCAG 1.4.11 asks 3:1 against the ground). */
  focus: PACK_STAGE_TEXT,
} as const;

/**
 * The game picker's cabinet (routes/games/GameCabinet.css): a grey-blue lacquered board-game
 * shelf, cool to sit on the page's cool ground. Its own material, like `revealColors`: only the
 * cabinet and the boxes standing in it read it. The shade is the cabinet's own shadow (inside the
 * bays, under each board, a box's contact shadow on a board); a shadow falling on the page takes the
 * theme's text colour (`--color-text-a16`, `--color-text-a45`). Published as `--cabinet-*`.
 */
const CABINET_SHADE = '#182C42';
/** The dark laid over a box's side face, over the box art (routes/games/GameBox.css). */
const GAME_BOX_SIDE_SHADE = '#0A0E14';
const cabinetColors = {
  /** The carcass and its side panels. */
  frame: '#9DB0C2',
  /** The side panels' outer edges and the plinth's foot. */
  frameDark: '#879CB0',
  /** The back panel inside each bay. */
  back: '#C6D3DF',
  /** A shelf board's top face. */
  board: '#AABDCE',
  /** A shelf board's front edge, and the crown's highlight. */
  boardEdge: '#CFDBE6',
  /** A shelf board's underside. */
  boardUnder: '#738A9F',
  shadeA25: withAlpha(CABINET_SHADE, 0.25),
  shadeA30: withAlpha(CABINET_SHADE, 0.3),
  shadeA32: withAlpha(CABINET_SHADE, 0.32),
  shadeA35: withAlpha(CABINET_SHADE, 0.35),
  shadeA45: withAlpha(CABINET_SHADE, 0.45),
  shadeA0: withAlpha(CABINET_SHADE, 0),
  /** A box's side face: the box art under this dark, 55% at the spine's outer edge to 30%. */
  boxSideShadeA55: withAlpha(GAME_BOX_SIDE_SHADE, 0.55),
  boxSideShadeA30: withAlpha(GAME_BOX_SIDE_SHADE, 0.3),
} as const;

/**
 * Translucent variants published as `--color-<token>-a<percent>` (e.g. `--color-primary-a25`).
 * CSS cannot derive them: `color-mix()` with variables needs Safari 16.2 and Chrome 111, above
 * the build target.
 */
const ALPHA_VARIANTS: readonly (readonly [keyof typeof colors, number])[] = [
  ['primary', 3],
  ['primary', 6],
  ['primary', 8],
  ['primary', 10],
  ['primary', 12],
  ['primary', 15],
  ['primary', 25],
  ['primary', 40],
  ['primary', 55],
  ['primaryDark', 40],
  ['primaryDark', 50],
  ['error', 10],
  ['error', 13],
  ['error', 15],
  ['error', 20],
  ['error', 40],
  ['error', 50],
  ['warning', 13],
  ['warning', 30],
  ['warning', 40],
  ['warning', 50],
  ['success', 40],
  ['info', 8],
  ['background', 85],
  ['text', 3],
  /* The cabinet's drop shadow on the page, and a box's shadow (routes/games). */
  ['text', 16],
  ['text', 45],
  ['textInverse', 20],
  ['textInverse', 65],
  ['textMuted', 30],
  ...(
    [
      'info',
      'success',
      'error',
      'warning',
      'primaryLight',
      'textSecondary',
      'textMuted',
      'categoryRound',
      'categoryHost',
    ] as const
  ).map((token) => [token, 12] as const),
  ...(['wolf', 'god', 'villager', 'third'] as const).flatMap((faction) =>
    [6, 12, 15, 25, 30].map((percent) => [faction, percent] as const),
  ),
];

/**
 * Translucent grounds that sit inside a colour-pressing key, pre-composited over surface (the key's
 * resting ground) so the key's press does not darken them (docs/DESIGN.md「按键」). Published as
 * `--color-<token>-a<percent>-on-surface`; each is the same pixel as the translucent tint on surface.
 */
const SURFACE_TINTS: readonly (readonly [keyof typeof colors, number])[] = [
  ...(['wolf', 'god', 'villager', 'third', 'info', 'success', 'error', 'warning'] as const).map(
    (token) => [token, 12] as const,
  ),
  ...(['primaryLight', 'textSecondary', 'textMuted'] as const).map((token) => [token, 12] as const),
  ['error', 10],
  ['primary', 8],
  /* SegmentedLinks' current page: an opaque selected fill (Tabs.css, pressColors tab-segmented-current). */
  ['primary', 15],
];

/**
 * Under `prefers-contrast: more` the hairline greys, which draw card and key edges and the
 * separators, are reinforced to the field-border ink (`--field-border`, 3:1 on every shared
 * surface, as an input's edge already is). The default palette keeps its quiet edges: text and
 * icons identify every control there (WCAG 1.4.11 asks a boundary of a control only where nothing
 * else does), and the reader who asks for more contrast gets the edges drawn.
 */
export const moreContrastColors = {
  border: colors.textMuted,
  borderLight: colors.textMuted,
} as const satisfies Partial<Record<keyof typeof colors, string>>;

/**
 * Every palette as its custom properties: `--color-*` with its alpha variants and surface tints,
 * `--report-*`, `--reveal-*`, `--pack-stage-*` and `--cabinet-*`.
 */
export function colorCustomProperties(): Record<string, string> {
  const properties: Record<string, string> = {};
  for (const [token, value] of Object.entries(colors)) {
    properties[toCustomPropertyName('color', token)] = value;
  }
  for (const [token, percent] of ALPHA_VARIANTS) {
    properties[`${toCustomPropertyName('color', token)}-a${percent}`] = withAlpha(
      colors[token],
      percent / 100,
    );
  }
  for (const [token, percent] of SURFACE_TINTS) {
    properties[`${toCustomPropertyName('color', token)}-a${percent}-on-surface`] = mix(
      colors.surface,
      colors[token],
      percent / 100,
    );
  }
  for (const [token, value] of Object.entries(reportColors)) {
    properties[toCustomPropertyName('report', token)] = value;
  }
  for (const [token, value] of Object.entries(revealColors)) {
    properties[toCustomPropertyName('reveal', token)] = value;
  }
  for (const [token, value] of Object.entries(packStageColors)) {
    properties[toCustomPropertyName('pack-stage', token)] = value;
  }
  for (const [token, value] of Object.entries(cabinetColors)) {
    properties[toCustomPropertyName('cabinet', token)] = value;
  }
  return properties;
}

/** The `prefers-contrast: more` overrides as custom properties (`moreContrastColors`). */
export function moreContrastCustomProperties(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(moreContrastColors).map(([token, value]) => [
      toCustomPropertyName('color', token),
      value,
    ]),
  );
}
