import { colors, packStageColors, revealColors, STATE_LAYER_PRESSED } from './colors';
import { contrast, luminance, mix, stackAlpha, withAlpha } from './colorUtils';

/**
 * Pressed looks (docs/DESIGN.md「按键」): the one source for every key's pressed fill and pressed
 * ink. A key's stylesheet names a scheme — `--press-fill: var(--press-<scheme>-fill)` with
 * `--press-ink: var(--press-<scheme>-ink)` — and never a colour of its own; the press contract
 * test (__tests__/press.contract.test.ts) checks that the key's resting ink and its resting and hover fills
 * are the scheme's, and colors.test checks every scheme: a visible step from its hover (or rest)
 * fill — deeper on a light ground, lighter on a dark stage — and its pressed ink at 4.5:1 on every
 * surface the key sits on. A scheme with a dark ink also gives the grey steps for text inside the
 * key (`--press-<scheme>-muted-grey` / `-secondary-grey`): the key names them as
 * `--press-grey-muted` / `--press-grey-secondary`, press.css hands them to its content as
 * `--_press-muted-ink` / `--_press-secondary-ink`, so grey text keeps 4.5:1 on the pressed fill too.
 */

/**
 * A white-label key (full-strength hue) presses halfway to the hue's own dark variant: a 12% white
 * layer would lighten it (the danger label falls to 4.17:1) and a 12% step toward the dark variant
 * cannot be seen (ΔE 1.4). Pinned in colors.test.
 */
const FILLED_PRESSED_STEP = 0.5;
/**
 * Fill steps between the action-zone tiers (docs/DESIGN.md「行动区」: awaited → primary, emphasized →
 * soft, decline / available → secondary, lookups → ghost) are already the smallest that read apart:
 * colors.test pins soft 1.2:1 from secondary (main), and secondary sits 1.23:1 from the white ghost.
 * Any darker pressed fill on secondary or ghost drops under 1.2:1 from the tier above (an 8% layer
 * gives 1.06:1 / 1.09:1), so a held lower key would read as the one above it. A scheme that declares
 * `below` therefore keeps its fill under the press; its press is the shadow drop and the depth
 * (`--press-shadow: var(--surface-button-shadow-pressed-recessed)`: the pressed edge, a field-border
 * hairline and the inset shade, kept under reduced motion). colors.test pins TIER_SEPARATION for every tier at rest and pressed.
 */
export const TIER_SEPARATION = 1.2;
/** An opaque scheme's pressed fill: one 12% layer, or the fill itself under a tier above. */
const opaquePressed = (spec: { readonly below?: Hex; readonly layer: Hex }, before: Hex): Hex =>
  spec.below === undefined ? mix(before, spec.layer, STATE_LAYER_PRESSED) : before;
/** A translucent fill's pressed alpha: one more 12% layer of its own hue, composed. */
const pressedAlpha = (alpha: number): number => stackAlpha(alpha, STATE_LAYER_PRESSED);

type Hex = string;

/** What the key shows at rest and under a hover, and what layers on it when pressed. */
type PressSchemeSpec =
  /** A white label on a full-strength hue: presses toward `dark`. */
  | { readonly kind: 'filled'; readonly rest: Hex; readonly dark: Hex; readonly ink: Hex }
  /** An opaque fill (hover fill if it has one) with `layer` at 12% over it (held under `below`). */
  | {
      readonly kind: 'opaque';
      readonly rest: Hex;
      readonly hover?: Hex;
      /** The next tier up's resting fill: the key keeps its own fill under the press (TIER_SEPARATION). */
      readonly below?: Hex;
      readonly layer: Hex;
      readonly ink: Hex;
      readonly pressedInk?: Hex;
    }
  /** Transparent at rest on `backdrops`; pressed: `layer` at 12% (over the hover fill if any). */
  | {
      readonly kind: 'clear';
      /** An icon-only key: its ink is graphic content (3:1), not body text. */
      readonly content?: 'icon';
      /** Set when the key's ink is its parent's (`color: inherit`), not the scheme's. */
      readonly inkFrom?: 'placement';
      readonly hover?: Hex;
      readonly layer: Hex;
      readonly ink: Hex;
      readonly pressedInk?: Hex;
      readonly backdrops: readonly Hex[];
    }
  /** A translucent tint of `hue` on `backdrops`; pressed: one more 12% layer of the hue. */
  | {
      readonly kind: 'tint';
      readonly hue: Hex;
      readonly alpha: number;
      readonly hoverAlpha?: number;
      readonly ink: Hex;
      readonly pressedInk?: Hex;
      /** An icon-only key's ink needs 3:1 (WCAG 1.4.11), a label 4.5:1. */
      readonly content?: 'icon';
      readonly backdrops: readonly Hex[];
    };

const PAGE_SURFACES = [colors.surface, colors.background] as const;
/** A button badge (Badge.css): the hover surface under its tone's ink (`--badge-text`). */
const badge = (ink: Hex, pressedInk?: Hex): PressSchemeSpec => ({
  kind: 'opaque',
  rest: colors.surfaceHover,
  layer: ink,
  ink,
  pressedInk,
});
const tint = (hue: Hex, percent: number, ink: Hex, pressedInk?: Hex): PressSchemeSpec => ({
  kind: 'tint',
  hue,
  alpha: percent / 100,
  ink,
  pressedInk,
  backdrops: PAGE_SURFACES,
});

/** An underline tab of `ink` on the page surfaces, and on its Indicator's `tint` at `alpha` over them. */
const underlineTab = (ink: Hex, tint: Hex, alpha: number, pressedInk?: Hex): PressSchemeSpec => ({
  kind: 'clear',
  layer: ink,
  ink,
  pressedInk,
  backdrops: [...PAGE_SURFACES, ...PAGE_SURFACES.map((surface) => mix(surface, tint, alpha))],
});

/**
 * Every pressed look a key may name (docs/DESIGN.md「按键」 lists which key names which).
 * `pressedInk` is set exactly where the resting ink falls under 4.5:1 on the pressed fill;
 * colors.test fails both a missing step and an unneeded one.
 */
export const PRESS_SCHEMES = {
  pine: { kind: 'filled', rest: colors.pine, dark: colors.primaryDark, ink: colors.textInverse },
  primary: {
    kind: 'filled',
    rest: colors.primary,
    dark: colors.primaryDark,
    ink: colors.textInverse,
  },
  danger: { kind: 'filled', rest: colors.error, dark: colors.errorText, ink: colors.textInverse },
  secondary: {
    kind: 'opaque',
    rest: colors.surfaceHover,
    below: colors.primaryContainer,
    layer: colors.text,
    ink: colors.text,
  },
  soft: {
    kind: 'opaque',
    rest: colors.primaryContainer,
    hover: colors.primaryContainerHover,
    layer: colors.primaryDark,
    ink: colors.primaryDark,
  },
  /** Ghost / outline: the tier under secondary (the room's lookup bar sits under its secondary keys). */
  'surface-primary': {
    kind: 'opaque',
    rest: colors.surface,
    below: colors.surfaceHover,
    layer: colors.primary,
    ink: colors.primary,
  },
  'surface-error': {
    kind: 'opaque',
    rest: colors.surface,
    layer: colors.error,
    ink: colors.error,
    pressedInk: colors.errorText,
  },
  'surface-text': { kind: 'opaque', rest: colors.surface, layer: colors.text, ink: colors.text },
  'surface-text-secondary': {
    kind: 'opaque',
    rest: colors.surface,
    layer: colors.textSecondary,
    ink: colors.textSecondary,
  },
  /** An unselected toned chip: white, its faction / status ink layered when pressed. */
  'surface-wolf': {
    kind: 'opaque',
    rest: colors.surface,
    layer: colors.wolfText,
    ink: colors.wolfText,
  },
  'surface-god': {
    kind: 'opaque',
    rest: colors.surface,
    layer: colors.godText,
    ink: colors.godText,
  },
  'surface-villager': {
    kind: 'opaque',
    rest: colors.surface,
    layer: colors.villagerText,
    ink: colors.villagerText,
  },
  'surface-third': {
    kind: 'opaque',
    rest: colors.surface,
    layer: colors.thirdText,
    ink: colors.thirdText,
  },
  'surface-success': {
    kind: 'opaque',
    rest: colors.surface,
    layer: colors.successText,
    ink: colors.successText,
  },
  /** Badges: the neutral, villager and third inks fall under AA on the pressed fill and step to text. */
  'surface-hover-muted': badge(colors.textMuted, colors.text),
  'surface-hover-wolf': badge(colors.wolfText),
  'surface-hover-god': badge(colors.godText),
  'surface-hover-villager': badge(colors.villagerText, colors.text),
  'surface-hover-third': badge(colors.thirdText, colors.text),
  'surface-hoverable-text': {
    kind: 'opaque',
    rest: colors.surface,
    hover: colors.surfaceHover,
    layer: colors.text,
    ink: colors.text,
  },
  'surface-hoverable-text-secondary': {
    kind: 'opaque',
    rest: colors.surface,
    hover: colors.surfaceHover,
    layer: colors.textSecondary,
    ink: colors.textSecondary,
  },
  'surface-hover-text-secondary': {
    kind: 'opaque',
    rest: colors.surfaceHover,
    layer: colors.textSecondary,
    ink: colors.textSecondary,
  },
  'background-text': {
    kind: 'opaque',
    rest: colors.background,
    layer: colors.text,
    ink: colors.text,
  },
  'background-text-secondary': {
    kind: 'opaque',
    rest: colors.background,
    layer: colors.textSecondary,
    ink: colors.textSecondary,
  },
  'background-hoverable-text-secondary': {
    kind: 'opaque',
    rest: colors.background,
    hover: colors.surfaceHover,
    layer: colors.textSecondary,
    ink: colors.textSecondary,
  },
  'team-a': {
    kind: 'opaque',
    rest: colors.teamAPaper,
    layer: colors.teamAInk,
    ink: colors.teamAInk,
  },
  'hand-host': {
    kind: 'opaque',
    rest: colors.handHostPaper,
    layer: colors.handHostInk,
    ink: colors.handHostInk,
  },
  'clear-primary': {
    kind: 'clear',
    layer: colors.primary,
    ink: colors.primary,
    backdrops: PAGE_SURFACES,
  },
  /**
   * The selected background-music track's pick area: clear over its track's primary a10 ground
   * (MusicSettingsPage.css), pressed one 12% primary layer over that ground, not a second tint.
   */
  'clear-primary-on-primary-a10': {
    kind: 'clear',
    layer: colors.primary,
    ink: colors.textSecondary,
    backdrops: PAGE_SURFACES.map((surface) => mix(surface, colors.primary, 0.1)),
  },
  'clear-text': { kind: 'clear', layer: colors.text, ink: colors.text, backdrops: PAGE_SURFACES },
  'clear-text-secondary': {
    kind: 'clear',
    layer: colors.textSecondary,
    ink: colors.textSecondary,
    backdrops: PAGE_SURFACES,
  },
  'clear-error': {
    kind: 'clear',
    layer: colors.error,
    ink: colors.error,
    pressedInk: colors.errorText,
    backdrops: PAGE_SURFACES,
  },
  /**
   * IconButton `plain`: transparent, its icon in its parent's colour (main: `color: inherit`), and a
   * hover fill like every icon key (main Button.css .icon-button:hover / :active paint surfaceHover),
   * so it presses 12% over that hover. The ink belongs to the placement: every call site's ground
   * and inherited ink is registered in __tests__/press.contract.test.ts.
   */
  'clear-hoverable-inherit': {
    kind: 'clear',
    content: 'icon',
    hover: colors.surfaceHover,
    layer: colors.textSecondary,
    ink: colors.textSecondary,
    inkFrom: 'placement',
    backdrops: PAGE_SURFACES,
  },
  /**
   * Disclosure `plain`: a label in its parent's colour with no hover (main Disclosure.css:188-192),
   * so it presses 12% on clear. The ink belongs to the placement: every call site's ground and
   * inherited ink is registered in __tests__/press.contract.test.ts.
   */
  'clear-inherit': {
    kind: 'clear',
    layer: colors.textSecondary,
    ink: colors.textSecondary,
    inkFrom: 'placement',
    backdrops: PAGE_SURFACES,
  },
  'clear-hoverable-text': {
    kind: 'clear',
    hover: colors.surfaceHover,
    layer: colors.text,
    ink: colors.text,
    backdrops: PAGE_SURFACES,
  },
  'clear-hoverable-text-secondary': {
    kind: 'clear',
    hover: colors.surfaceHover,
    layer: colors.textSecondary,
    ink: colors.textSecondary,
    backdrops: PAGE_SURFACES,
  },
  /** Disclosure `link` on a team's card: the team's ink over the hover surface. */
  'clear-hoverable-team-a': {
    kind: 'clear',
    hover: colors.surfaceHover,
    layer: colors.teamAInk,
    ink: colors.teamAInk,
    backdrops: [colors.surface],
  },
  'clear-hoverable-team-b': {
    kind: 'clear',
    hover: colors.surfaceHover,
    layer: colors.teamBInk,
    ink: colors.teamBInk,
    backdrops: [colors.surface],
  },
  'primary-a8': tint(colors.primary, 8, colors.primary),
  'primary-a10': tint(colors.primary, 10, colors.primary),
  'primary-a12': tint(colors.primary, 12, colors.primary),
  'primary-a15': tint(colors.primary, 15, colors.primary),
  /** A selected secondary key or option: the tint under the dark primary label. */
  'primary-a15-dark-ink': tint(colors.primary, 15, colors.primaryDark),
  'primary-a25': tint(colors.primary, 25, colors.primaryDark),
  /** The neutral chip's selected tint: its ink is the primary text (the neutral hue misses AA). */
  'text-secondary-a12': tint(colors.textSecondary, 12, colors.text),
  'success-a12': tint(colors.success, 12, colors.successText, colors.text),
  'warning-a12': tint(colors.warning, 12, colors.warningText),
  'error-a10': tint(colors.error, 10, colors.errorText, colors.text),
  'wolf-a12': tint(colors.wolf, 12, colors.wolfText),
  'wolf-a15': tint(colors.wolf, 15, colors.wolfText),
  'god-a12': tint(colors.god, 12, colors.godText),
  'god-a15': tint(colors.god, 15, colors.godText),
  'villager-a12': tint(colors.villager, 12, colors.villagerText, colors.text),
  'villager-a15': tint(colors.villager, 15, colors.villagerText, colors.text),
  'third-a12': tint(colors.third, 12, colors.thirdText),
  'third-a15': tint(colors.third, 15, colors.thirdText),
  /** Spotmatch's symbols: clear at rest, a primary veil under a hover; the symbol is a picture. */
  'clear-hover-primary-a12': {
    kind: 'tint',
    hue: colors.primary,
    alpha: 0,
    hoverAlpha: 0.12,
    ink: colors.text,
    backdrops: PAGE_SURFACES,
  },
  /**
   * IconButton over a photo: the media scrim, a white icon (WCAG 1.4.11: 3:1 for a graphic). The
   * photo is the backdrop; white is its worst case.
   */
  'on-media': {
    kind: 'tint',
    hue: colors.text,
    alpha: 0.6,
    ink: colors.textInverse,
    content: 'icon',
    backdrops: [colors.surface],
  },
  /**
   * Tabs (Tabs.css): the tab key is transparent over its list, and over the Indicator when
   * selected, so each tab scheme is checked on those grounds. Its layer is the tab's own ink.
   */
  'tab-segmented': {
    kind: 'clear',
    layer: colors.textSecondary,
    ink: colors.textSecondary,
    backdrops: [colors.surface],
  },
  /** The selected segmented tab, over its Indicator (primary at 15% on the list's surface). */
  'tab-segmented-selected': {
    kind: 'clear',
    layer: colors.primary,
    ink: colors.primary,
    backdrops: [mix(colors.surface, colors.primary, 0.15)],
  },
  /**
   * A team segmented control (one side per value): the track is the hover surface, the selected
   * value's Indicator the plain surface under the team's ink.
   */
  'tab-segmented-team': {
    kind: 'clear',
    layer: colors.textSecondary,
    ink: colors.textSecondary,
    backdrops: [colors.surfaceHover],
  },
  'tab-segmented-team-a-selected': {
    kind: 'clear',
    layer: colors.teamAInk,
    ink: colors.teamAInk,
    backdrops: [colors.surface],
  },
  'tab-segmented-team-b-selected': {
    kind: 'clear',
    layer: colors.teamBInk,
    ink: colors.teamBInk,
    backdrops: [colors.surface],
  },
  /**
   * SegmentedLinks' current page (admin): page links draw no Indicator, so the current link paints
   * its own resting fill — primary at 15% flattened on the list's surface — and presses one layer
   * deeper; a translucent press layer would replace the a15 fill and lighten the key.
   */
  'tab-segmented-current': {
    kind: 'opaque',
    rest: mix(colors.surface, colors.primary, 0.15),
    layer: colors.primary,
    ink: colors.primary,
  },
  /** Underline tabs carry their tone's ink selected or not; selected, the Indicator tints the ground. */
  'tab-underline': underlineTab(colors.primary, colors.primary, 0.08),
  'tab-underline-wolf': underlineTab(colors.wolf, colors.wolf, 0.06, colors.wolfText),
  'tab-underline-god': underlineTab(colors.god, colors.god, 0.06, colors.godText),
  'tab-underline-villager': underlineTab(colors.villagerText, colors.villager, 0.06),
  'tab-underline-third': underlineTab(colors.thirdText, colors.third, 0.06),
  /** The identity card's segmented choice (no Indicator on the stage): paper type on the ink. */
  'reveal-stage-tab': {
    kind: 'clear',
    layer: revealColors.paper,
    ink: revealColors.paper,
    backdrops: [revealColors.ink],
  },
  /** Its checked value: a paper face under the ink type. */
  'reveal-stage-tab-checked': {
    kind: 'opaque',
    rest: revealColors.paper,
    layer: revealColors.ink,
    ink: revealColors.ink,
  },
  'stage-primary': {
    kind: 'filled',
    rest: revealColors.accent,
    dark: revealColors.accentDark,
    ink: colors.textInverse,
  },
  'reveal-stage-key': {
    kind: 'tint',
    hue: revealColors.paper,
    alpha: 0.12,
    hoverAlpha: 0.2,
    ink: revealColors.paper,
    backdrops: [revealColors.ink],
  },
  'pack-stage-key': {
    kind: 'opaque',
    rest: packStageColors.keyFill,
    layer: packStageColors.keyInk,
    ink: packStageColors.keyInk,
  },
} as const satisfies Record<string, PressSchemeSpec>;

export type PressSchemeName = keyof typeof PRESS_SCHEMES;

/** A scheme resolved: the fill the key shows when touched, its pressed fill and pressed ink. */
export interface PressLook {
  readonly before: string;
  readonly pressed: string;
  readonly pressedInk: Hex;
  /** What muted and secondary text inside the key reads while pressed (unset for light type). */
  readonly greys?: PressGreys;
}

/** The grey steps for text inside a pressed key: `--press-<scheme>-muted-grey` / `-secondary-grey`. */
export interface PressGreys {
  readonly muted: Hex;
  readonly secondary: Hex;
}

/** WCAG AA for body text (1.4.3). */
const LABEL_CONTRAST = 4.5;
/** Type above this relative luminance is light type (white, a stage's paper): such keys hold no greys. */
const LIGHT_INK_LUMINANCE = 0.5;

/** The opaque colours the pressed fill shows on: the fill itself, or the layer over each ground. */
function pressedGrounds(spec: PressSchemeSpec): readonly Hex[] {
  switch (spec.kind) {
    case 'filled':
      return [mix(spec.rest, spec.dark, FILLED_PRESSED_STEP)];
    case 'opaque':
      return [opaquePressed(spec, spec.hover ?? spec.rest)];
    case 'clear':
      return spec.hover === undefined
        ? spec.backdrops.map((ground) => mix(ground, spec.layer, STATE_LAYER_PRESSED))
        : [mix(spec.hover, spec.layer, STATE_LAYER_PRESSED)];
    case 'tint':
      return spec.backdrops.map((ground) =>
        mix(ground, spec.hue, pressedAlpha(spec.hoverAlpha ?? spec.alpha)),
      );
  }
}

/**
 * Grey text inside a pressed key (OptionRow's count, a card's subtitle) keeps 4.5:1: each grey reads
 * itself where it still does on every pressed ground, else the next darker grey, else the text
 * colour. A key with light type (a white label, a stage's paper) carries no greys.
 */
function pressedGreys(spec: PressSchemeSpec): PressGreys | undefined {
  if (luminance(spec.ink) > LIGHT_INK_LUMINANCE) return undefined;
  const grounds = pressedGrounds(spec);
  const firstReadable = (inks: readonly Hex[]): Hex =>
    inks.find((ink) => grounds.every((ground) => contrast(ink, ground) >= LABEL_CONTRAST)) ??
    colors.text;
  return {
    muted: firstReadable([colors.textMuted, colors.textSecondary]),
    secondary: firstReadable([colors.textSecondary]),
  };
}

export function pressLook(spec: PressSchemeSpec): PressLook {
  const look = pressedFill(spec);
  const greys = pressedGreys(spec);
  return greys === undefined ? look : { ...look, greys };
}

function pressedFill(spec: PressSchemeSpec): PressLook {
  switch (spec.kind) {
    case 'filled':
      return {
        before: spec.rest,
        pressed: mix(spec.rest, spec.dark, FILLED_PRESSED_STEP),
        pressedInk: spec.ink,
      };
    case 'opaque': {
      const before = spec.hover ?? spec.rest;
      return {
        before,
        pressed: opaquePressed(spec, before),
        pressedInk: spec.pressedInk ?? spec.ink,
      };
    }
    case 'clear':
      return spec.hover === undefined
        ? {
            before: 'transparent',
            pressed: withAlpha(spec.layer, STATE_LAYER_PRESSED),
            pressedInk: spec.pressedInk ?? spec.ink,
          }
        : {
            before: spec.hover,
            pressed: mix(spec.hover, spec.layer, STATE_LAYER_PRESSED),
            pressedInk: spec.pressedInk ?? spec.ink,
          };
    case 'tint': {
      const alpha = spec.hoverAlpha ?? spec.alpha;
      return {
        before: withAlpha(spec.hue, alpha),
        pressed: withAlpha(spec.hue, pressedAlpha(alpha)),
        pressedInk: spec.pressedInk ?? spec.ink,
      };
    }
  }
}

/**
 * Every scheme as custom properties: `--press-<scheme>-fill`, `--press-<scheme>-ink` and, for a
 * scheme with grey content, `--press-<scheme>-muted-grey` / `-secondary-grey`. Published with the
 * palette it derives from (theme/colorTokenSheet.ts).
 */
export function pressCustomProperties(): Record<string, string> {
  const properties: Record<string, string> = {};
  for (const [name, spec] of Object.entries(PRESS_SCHEMES)) {
    const look = pressLook(spec);
    properties[`--press-${name}-fill`] = look.pressed;
    properties[`--press-${name}-ink`] = look.pressedInk;
    if (look.greys !== undefined) {
      properties[`--press-${name}-muted-grey`] = look.greys.muted;
      properties[`--press-${name}-secondary-grey`] = look.greys.secondary;
    }
  }
  return properties;
}
