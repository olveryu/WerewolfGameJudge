/**
 * Stylelint for the web client's stylesheets (UI drift lock plan §3, community tools only).
 *
 * Design values come from the theme: colors, corners, z-index, spacing, type and shadows are
 * written as `var(--token)` (`scale-unlimited/declaration-strict-value`), and every custom
 * property read is one some stylesheet declares or the theme publishes at start-up
 * (`csstools/value-no-unknown-custom-properties`). Existing problems are recorded in
 * `stylelint-suppressions.json` (Stylelint bulk suppressions); after fixing some, rerun
 * `pnpm run lint:css:suppress` to drop their entries.
 */

import { globSync } from 'node:fs';
import { DIALOG_PART_CLASSES } from './packages/web/src/components/dialogParts.mjs';
import { PRESS_KEYS } from './packages/web/src/components/pressKeys.mjs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The repository root: globs and imports resolve from here, whatever the working directory. */
const ROOT = fileURLToPath(new URL('.', import.meta.url));

import { createJiti } from 'jiti';

/** The theme's token sheet: the one place raw design values are written. */
const TOKEN_SHEET = 'packages/web/src/theme/tokens.css';

/**
 * Custom properties the app publishes from TypeScript, read from their sources: the colours'
 * adopted stylesheet (`--color-*`, `--report-*`, the pressed looks `--press-<scheme>-*`), on the
 * document root at start-up (`--avatar-corner-ratio`, the script-timed `--duration-*`) and on the
 * gacha pages' roots (`--gacha-*`, the pack stage's `applyPackPalette`).
 */
async function publishedProperties() {
  const jiti = createJiti(import.meta.url, {
    // The web client's `@/` import alias (packages/web/tsconfig.json `paths`).
    alias: { '@/': join(ROOT, 'packages/web/src/') },
  });
  // Every colour, the pressed looks included: a key naming an unknown scheme fails here.
  const { publishedColorProperties } = await jiti.import(
    './packages/web/src/theme/colorTokenSheet.ts',
  );
  const { applyAvatarShapeTokens } = await jiti.import('./packages/web/src/config/avatarShape.ts');
  const { applyMotionTokens } = await jiti.import('./packages/web/src/theme/motion.ts');
  const customProperties = { ...publishedColorProperties() };
  const root = { style: { setProperty: (name, value) => (customProperties[name] = value) } };
  applyAvatarShapeTokens(root);
  applyMotionTokens(root);
  const { applyPackPalette } = await jiti.import(
    './packages/web/src/features/gacha/gachaPalette.ts',
  );
  applyPackPalette(root);
  return { customProperties };
}

/**
 * The viewport breakpoints a player stylesheet may write (`media-feature-name-value-allowed-list`):
 * the window classes read from `theme/windowClass.ts`, plus a content threshold a screen sets for
 * itself, allowed in that one stylesheet beside its reason (`WINDOW_MEDIA_THRESHOLDS`). The rule
 * reads `width`/`height` in the prefix and the range syntax alike. Container queries size a
 * component to its own box and are not window breakpoints; Stylelint has no rule over their
 * values. Admin keeps its own desktop layout rules.
 */
async function windowMediaValues() {
  const jiti = createJiti(import.meta.url);
  const { WINDOW_COMPACT_MAX_WIDTH, WINDOW_EXPANDED_MIN_WIDTH, WINDOW_COMPACT_MAX_HEIGHT } =
    await jiti.import('./packages/web/src/theme/windowClass.ts');
  return {
    '/^(min-|max-)?width$/': [`${WINDOW_COMPACT_MAX_WIDTH}px`, `${WINDOW_EXPANDED_MIN_WIDTH}px`],
    '/^(min-|max-)?height$/': [`${WINDOW_COMPACT_MAX_HEIGHT}px`],
  };
}
const WINDOW_MEDIA_VALUES = await windowMediaValues();

/** Content thresholds, one stylesheet each: `file → { feature: value }`. */
const WINDOW_MEDIA_THRESHOLDS = {
  // The pinned preview, tabs and footer leave fewer than two rows of cells below this height.
  'packages/web/src/routes/appearance/AppearancePage.css': { height: '640px' },
  // The pinned action zone tightens its margins so more of the scrolling seat column shows.
  'packages/web/src/features/room/components/RoomActionStatus.css': { height: '560px' },
};

/** The allowed values with one stylesheet's own threshold added. */
function windowMediaRule(threshold = {}) {
  const values = Object.fromEntries(
    Object.entries(WINDOW_MEDIA_VALUES).map(([feature, allowed]) => {
      const own = Object.entries(threshold)
        .filter(([name]) => new RegExp(feature.slice(1, -1)).test(name))
        .map(([, value]) => value);
      return [feature, [...allowed, ...own]];
    }),
  );
  return [
    values,
    {
      message: (name, value) =>
        `"${name}: ${value}" is no window class (theme/windowClass.ts); a screen's own content threshold is registered in stylelint.config.mjs WINDOW_MEDIA_THRESHOLDS with its reason.`,
    },
  ];
}

/** Art sheets draw illustrations, not UI; their selectors stay under their own prefix. */
const ART_SHEETS = {
  'packages/web/src/boot/bootSplash.css': 'boot',
  'packages/web/src/components/nameStyles/nameStyles.css': 'name-style',
  'packages/web/src/routes/bench/SceneBench.css': 'bench',
  'packages/web/src/scene/scene.css': 'scene-canvas',
  'packages/web/src/theme/nightArt.css': 'night-art',
};

/**
 * One avatar shape (config/avatarShape.ts, plan §3 P9). `Avatar` sets its own corners; the
 * elements hosting it and the stages it enters through cut nothing; a square box around it takes
 * its corners from the shared `avatar-concentric` rule alone. Any class named with an `avatar`
 * segment (`seat-avatar`, `lobby-player-avatar`) is held to this by its name; a host or box named
 * otherwise is listed below. The rendered shapes are pinned by the visual gate's avatar gallery.
 */
const AVATAR_NAMED = '[\\w-]*avatar[\\w-]*';
const AVATAR_HOSTS_AND_STAGES = [
  'account-entry',
  'appearance-avatar-preview',
  'appearance-cell-thumb',
  'appearance-hero-avatar',
  'login-strip-portrait',
  'resident-tile-avatar',
  'resident-tile-ghosts',
  'resident-tile-stage',
  'reward-preview',
  'seat-avatar',
  'seat-avatar-ghosts',
  'seat-avatar-stage',
  'settings-teaser-item',
  'toolbox-room-avatar',
  'ui-gallery-avatars',
  'undercover-reveal-identity',
  'unlocks-thumb',
];
const AVATAR_CONCENTRIC_BOXES = [
  'admin-avatar',
  'appearance-cell',
  'appearance-cell-upload',
  'avatar-concentric',
  'profile-avatar',
  'profile-equip-preview',
  'resident-tile',
  'seat-status-emphasis',
  'seat-tile-button',
  'settings-avatar',
  'settings-teaser-lock',
  'unlocks-cell-frame',
];
const AVATAR_SHEET = 'packages/web/src/components/avatar/Avatar.css';
const AVATAR_CONCENTRIC_SHEET = 'packages/web/src/components/avatar/avatarConcentric.css';
/** Only Avatar.css (the avatar's corners) and avatarConcentric.css (boxes around it) read the ratio. */
const AVATAR_RATIO_READ = '/--avatar-corner-ratio/';
/**
 * The raw radius scale (`--radius-8`, `--radius-12` …) is read only by tokens.css: a component
 * names its corner by purpose (`--radius-control`, `--radius-card` …, plan §4 P3).
 */
const RAW_RADIUS_READ = '/--radius-\\d/';
/**
 * Likewise the raw duration scale (`--duration-100` …): a component names its speed by purpose
 * (`--duration-fast`, `--duration-loop` …, docs/DESIGN.md「动效」).
 */
const RAW_DURATION_READ = '/--duration-\\d/';
/**
 * The admin console has no theme of its own: it reads the site's semantic tokens like every page
 * (the `--admin-*` aliases are gone, docs/admin-console-redesign.md). Nobody reads `--admin-*`.
 */
const ADMIN_ALIAS_READ = '/var\\(--admin-/';
/**
 * A header is the header band (`--size-header-band`: 56px of content under the notch inset). Only
 * tokens.css reads the bare `--size-header`, so no sheet sizes a header without the inset again.
 */
const BARE_HEADER_READ = '/var\\(\\s*--size-header\\s*[,)]/';
/**
 * Overlays stack in one place (Ark UI's Styling guide, "Z-Index"): only AppDialog.css reads the
 * overlay base and the layer order zag writes (`--layer-index`, `--z-index`), so no sheet lifts a
 * dialog over the ones opened after it again.
 */
const OVERLAY_LAYER_READ = '/var\\(\\s*--(layer-overlay|layer-index|z-index)\\s*[,)]/';
const APP_DIALOG_SHEET = 'packages/web/src/components/AppDialog.css';
/** The class names AppDialog.css owns for the dialog (SHARED_COMPONENT_CLASSES). */
const APP_DIALOG_CLASSES = 'app-dialog[\\w-]*';
/**
 * The band alone is a height without its inset padding: a header sizes itself with the
 * `page-header-band` class (HeaderSurface.css), the one place that pairs the two. Another sheet
 * may offset by the band (`top`, `scroll-padding-top`, `calc(100dvh - …)`), never size a box
 * with it alone.
 */
const HEADER_SIZE_PROPS = '/^(min-|max-)?(height|block-size)$/';
const BAND_AS_SIZE = '/^\\s*(calc\\(\\s*)?var\\(\\s*--size-header-band\\b[^)]*\\)\\s*\\)?\\s*$/i';
/** Each value read the root forbids; an owner sheet's override exempts only its own. */
const VALUE_READS = {
  avatarRatio: AVATAR_RATIO_READ,
  rawRadius: RAW_RADIUS_READ,
  rawDuration: RAW_DURATION_READ,
  adminAlias: ADMIN_ALIAS_READ,
  bareHeader: BARE_HEADER_READ,
  overlayLayer: OVERLAY_LAYER_READ,
};
const valueReadMessage = (property, value) =>
  `"${property}: ${value}": only Avatar.css and avatarConcentric.css read --avatar-corner-ratio; only tokens.css reads the raw --radius-<n> and --duration-<n> scales (use a purpose token such as --radius-control or --duration-fast); nothing reads --admin-* (use the semantic tokens); only AppDialog.css reads --layer-overlay, --layer-index and --z-index (overlays stack there alone); only tokens.css reads the bare --size-header; a header takes its height from the page-header-band class (HeaderSurface.css), not --size-header-band alone.`;
/** @param {{ exempt?: Array<keyof typeof VALUE_READS | 'bandAsSize'> }} [options] */
const valueReadRule = ({ exempt = [] } = {}) => {
  const primary = {
    '/.*/': Object.entries(VALUE_READS)
      .filter(([name]) => !exempt.includes(name))
      .map(([, read]) => read),
  };
  if (!exempt.includes('bandAsSize')) primary[HEADER_SIZE_PROPS] = [BAND_AS_SIZE];
  return [primary, { message: valueReadMessage }];
};
/**
 * The two page headers take their block size and top inset from `.page-header-band` alone: the
 * band and the header's own class tie on specificity, so a header rule that sets its block
 * padding or height would win or lose on stylesheet order. A header rule sets inline padding only.
 */
const HEADER_CLASSES = ['screen-header', 'room-header'];
/** A header class in a selector's subject compound (not an ancestor, a pseudo-element or a `:not()`). */
const HEADER_SUBJECT = `(^|,)[^,]*(?<!:not\\()\\.(${HEADER_CLASSES.join('|')})(?![\\w-])(?![^\\s>+~,]*::)[^\\s>+~,]*\\s*(,|$)`;
/** Block padding, a height of its own, or a box model that moves the inset outside the band. */
const HEADER_BLOCK_PROPS = [
  'padding',
  'padding-top',
  'padding-bottom',
  '/^padding-block/',
  HEADER_SIZE_PROPS,
  'box-sizing',
];
const SHAPING = ['/radius$/', 'corner-shape', 'clip-path', '/^mask/', 'all'];
/**
 * A keyframe block (`from`, `to`, `50%`): an animation outranks every normal declaration, inline
 * styles included, so a keyframe that shapes would reshape whatever runs it. No animation shapes.
 */
const KEYFRAME_SELECTOR = '/^\\s*(from|to|[\\d.]+%)(\\s*,\\s*(from|to|[\\d.]+%))*\\s*$/';

/**
 * Shared components own their look (plan §4 P4): each class below is styled only by the sheet
 * that ships it. Another sheet places the component from its own wrapper element and may only
 * exclude these classes inside `:not()`.
 */
const SHARED_COMPONENT_CLASSES = {
  'packages/web/src/components/AlertDialog.css': ['alert-dialog[\\w-]*'],
  [APP_DIALOG_SHEET]: [APP_DIALOG_CLASSES, 'app-drawer[\\w-]*'],
  'packages/web/src/components/AppToaster.css': ['app-toast[\\w-]*'],
  'packages/web/src/components/Badge.css': ['badge[\\w-]*'],
  'packages/web/src/components/blockScroller.css': ['block-scroller'],
  'packages/web/src/components/BottomSheet.css': ['bottom-sheet[\\w-]*'],
  'packages/web/src/components/Button.css': ['button', 'icon-button'],
  'packages/web/src/components/CardFace.css': ['card-face'],
  'packages/web/src/components/DecisionDialog.css': ['decision-dialog[\\w-]*'],
  'packages/web/src/components/PanelDialog.css': ['panel-dialog[\\w-]*', 'panel-subpage[\\w-]*'],
  'packages/web/src/components/PickerSheet.css': ['picker-sheet[\\w-]*'],
  'packages/web/src/components/Chip.css': ['chip'],
  'packages/web/src/components/nameStyles/nameStyles.css': ['name-style'],
  'packages/web/src/components/Checkbox.css': ['checkbox'],
  'packages/web/src/components/ChoiceCard.css': [
    'choice-card',
    'choice-check',
    'choice-image',
    'choice-label',
    'choice-row',
  ],
  'packages/web/src/components/Disclosure.css': ['disclosure[\\w-]*'],
  'packages/web/src/components/ExpandableImage.css': ['expandable-image[\\w-]*'],
  'packages/web/src/components/FieldShortcut.css': ['field-shortcut'],
  'packages/web/src/components/GameRules.css': ['game-rules[\\w-]*'],
  'packages/web/src/components/GameSettings.css': ['game-settings[\\w-]*'],
  'packages/web/src/components/GameStatsPanel.css': ['game-stats[\\w-]*'],
  'packages/web/src/components/HeaderSurface.css': [
    'page-header-band',
    'page-header-surface',
    'ink-divider',
  ],
  'packages/web/src/components/InkNotes.css': [
    'ink-(card|note|underline|aside|ticks|steps|number|circle|focus|empty-mark)',
  ],
  'packages/web/src/components/IconTile.css': ['icon-tile[\\w-]*'],
  'packages/web/src/components/IndeterminateProgressBar.css': ['indeterminate-progress[\\w-]*'],
  'packages/web/src/components/inlineScroller.css': ['inline-scroller'],
  'packages/web/src/components/LoadingScreen.css': ['loading-screen[\\w-]*'],
  'packages/web/src/components/MediaViewer.css': ['media-viewer[\\w-]*'],
  'packages/web/src/components/NumPad.css': ['numpad[\\w-]*'],
  'packages/web/src/components/OptionList.css': ['option-list[\\w-]*'],
  'packages/web/src/components/OptionRow.css': ['option-row[\\w-]*'],
  'packages/web/src/components/OptionTiles.css': ['option-tiles?[\\w-]*'],
  'packages/web/src/components/PaperboardPanel.css': ['paperboard-panel'],
  'packages/web/src/components/Pressable.css': ['pressable'],
  'packages/web/src/components/Radio.css': ['radio'],
  'packages/web/src/components/RolePortrait.css': ['role-portrait'],
  'packages/web/src/components/ScreenHeader.css': ['screen-header[\\w-]*'],
  'packages/web/src/components/SectionHeading.css': ['section-heading[\\w-]*'],
  'packages/web/src/components/Select.css': [
    'select-fitted',
    'select-row[\\w-]*',
    'select-trigger[\\w-]*',
  ],
  'packages/web/src/components/SeatDot.css': ['seat-dot[\\w-]*'],
  'packages/web/src/components/Spinner.css': ['spinner'],
  'packages/web/src/components/Stepper.css': ['stepper[\\w-]*'],
  'packages/web/src/components/Switch.css': ['switch'],
  'packages/web/src/components/Tabs.css': ['tab', 'tab-label', 'tab-list', 'tab-panel', 'tabs'],
  'packages/web/src/components/TextField.css': ['text-field[\\w-]*'],
  'packages/web/src/features/drawing/components/DrawingReactionCountList.css': [
    'drawing-reaction-count-list[\\w-]*',
  ],
  'packages/web/src/features/drawing/components/DrawingReactionChips.css': [
    'drawing-reaction-chips[\\w-]*',
  ],
  'packages/web/src/features/drawing/components/DrawingAnswerBanner.css': [
    'drawing-answer-banner[\\w-]*',
  ],
  'packages/web/src/features/drawing/components/DrawingArtistCaption.css': [
    'drawing-artist-caption[\\w-]*',
  ],
  'packages/web/src/features/room/components/RoomRanking.css': ['room-ranking[\\w-]*'],
  'packages/web/src/features/room/components/RoomStagePanel.css': ['room-stage-panel[\\w-]*'],
  'packages/web/src/features/room/components/RoomTaskHeading.css': ['room-task-heading[\\w-]*'],
  'packages/web/src/features/room/components/RoomWaitingCard.css': ['room-waiting-card[\\w-]*'],
  'packages/web/src/features/room/components/RoomViewerNotice.css': ['room-viewer-notice[\\w-]*'],
  'packages/web/src/features/room/components/StageTimerChip.css': ['stage-timer'],
  'packages/web/src/features/room/components/GalleryRelayEntry.css': ['gallery-relay-entry[\\w-]*'],
  'packages/web/src/features/room/components/RoomTaskFrame.css': [
    'room-task-frame[\\w-]*',
    'room-task-viewport[\\w-]*',
  ],
};
/** A class selector for any of `names`, outside `:not()`. */
const componentSelector = (names) => `/(?<!:not\\([^)]*)\\.(${names.join('|')})(?![\\w-])/`;
const SHARED_COMPONENT_MESSAGE =
  'Shared components are styled only by their own sheet: pass a variant, size or tone, and place the component from a wrapper element.';
/**
 * The `button` element outside `:not()`: shared `<Button>`/`<IconButton>` render one, so an element selector
 * restyles them as surely as `.button` does. A native button is styled by its own class (`button.spotmatch-symbol`).
 */
const BUTTON_ELEMENT_SELECTOR = '/(?<![\\w\'"=.#-]|:not\\([^)]*)button(?![\\w.-])/';
/**
 * The native field elements and their parts outside `:not()`: they render only inside the field
 * components (TextField, TextArea, Checkbox, Radio, Switch), whose sheets alone style them, and a
 * native select renders nowhere (a choice from a list is the shared Select, a pick sheet), so no
 * sheet styles one. Besides the elements: an input picked by its `type` attribute alone
 * (`.x [type=checkbox]`) and the field pseudo-elements (`::placeholder`, `::picker`,
 * `::picker-icon`, `::checkmark`).
 */
const FIELD_ELEMENT_SELECTORS = [
  '/(?<![\\w\'"=.#(-]|:not\\([^)]*)(input|textarea|select|option|optgroup)(?![\\w-])/',
  '/(?<!:not\\([^)]*)\\[type(?![\\w-])/',
  '/::(placeholder|picker|picker-icon|checkmark)(?![\\w-])/',
];
const FIELD_SHEETS = [
  'packages/web/src/components/Checkbox.css',
  'packages/web/src/components/Radio.css',
  'packages/web/src/components/Switch.css',
  'packages/web/src/components/TextField.css',
];
/**
 * A rule whose subject (not an ancestor, a pseudo-element or a `:not()`) is a part class a
 * primitive passes to AppDialog (components/dialogParts.mjs, the list ESLint holds those classes
 * to). Its stacking is AppDialog.css's alone (OVERLAY_LAYER_READ): another rule of the same
 * specificity later in the cascade would lift or sink the overlay out of the stack. A class selector
 * matches case-sensitively, so the class is matched as written; a CSS escape inside the class name (`.media\\-viewer`)
 * is not read, nor is a structural selector that reaches the part without its class
 * (`body > div > div`): the class list, not the selector text, is what this check holds.
 */
const DIALOG_PART_SUBJECT = `(^|,)[^,]*?(?<!:not\\([^)]*)\\.(${DIALOG_PART_CLASSES.join('|')})(?![\\w-])(?![^\\s>+~,]*::)[^\\s>+~,]*\\s*(,|$)`;
/**
 * What restacks a part: z-index and `all` (it resets z-index too), in any letter case as CSS
 * reads property names, and two of the three layer properties AppDialog.css reads (zag's
 * --layer-index, its copy --z-index; custom property names are case-sensitive). The third, the
 * --layer-overlay base, is declared by tokens.css alone in any rule (DISALLOWED_PROPERTIES).
 */
const DIALOG_LAYER_PROPS = ['/^(z-index|all)$/i', '--layer-index', '--z-index'];
/**
 * Ark marks every dialog and drawer part with `data-scope` and `data-part`, and AppDialog renders
 * every one, so selecting either attribute restyles them (and can lift one out of the stack) as
 * surely as `.app-dialog-positioner` does. HTML attribute names match in any letter case, so the
 * names are matched in any case too. Only AppDialog.css selects them; no other sheet selects any
 * `[data-scope]` or `[data-part]` (Ark's other components are styled by their own classes), nor
 * `[aria-modal]`, which only a dialog carries.
 */
const DIALOG_ATTRIBUTE_NAMES = ['/^data-(scope|part)$/i', '/^aria-modal$/i'];
/**
 * A dialog is selected by its class, never by its role (`[role=dialog]`, `[role='alertdialog' i]`);
 * other roles (`[role='region']`) stay selectable. The value is matched however it is quoted,
 * spaced or cased; `role` is matched in any case.
 */
const DIALOG_ROLE_SELECTOR = '/\\[\\s*role\\s*[~|^$*]?=\\s*[\'"]?\\s*(alert)?dialog/i';
/**
 * `selector-attribute-name-disallowed-list`: [data-press] outside press.css (`press`), a [class]
 * attribute selector (`classAttribute`; admin.css spans by a class family) and the dialog
 * attributes outside AppDialog.css (`dialogParts`).
 */
const attributeNameRule = ({ press = true, classAttribute = true, dialogParts = true } = {}) => [
  [
    ...(press ? ['data-press', 'data-press-feedback'] : []),
    ...(classAttribute ? ['class'] : []),
    ...(dialogParts ? DIALOG_ATTRIBUTE_NAMES : []),
  ],
  {
    message: (name) =>
      /^(data-(scope|part)|aria-modal)$/i.test(name)
        ? `[${name}]: only AppDialog.css selects Ark's dialog and drawer parts; a primitive styles its own part class (components/dialogParts.mjs).`
        : name === 'class'
          ? `${PRESS_MESSAGE_PREFIX}a class is selected by name, never by a [class] attribute selector ([class*=…], [class~=…]: a key check reads the name).`
          : `${PRESS_MESSAGE_PREFIX}only components/press.css selects [data-press] / [data-press-feedback].`,
  },
];
/**
 * `pressSheet`: press.css draws the forced-colours press ring on every native key (`button`,
 * `a[href]`), with or without a key class, so it selects the button element; it still selects no
 * shared component class.
 */
const sharedComponentRule = (
  ownedNames,
  { reset = false, fieldOwner = false, pressSheet = false } = {},
) => [
  [
    DIALOG_ROLE_SELECTOR,
    componentSelector(
      Object.values(SHARED_COMPONENT_CLASSES)
        .flat()
        .filter((name) => !ownedNames.includes(name)),
    ),
    ...(ownedNames.includes('button') || reset || pressSheet ? [] : [BUTTON_ELEMENT_SELECTOR]),
    ...(fieldOwner || reset ? [] : FIELD_ELEMENT_SELECTORS),
  ],
  {
    splitList: true,
    message: (selector) =>
      new RegExp(DIALOG_ROLE_SELECTOR.slice(1, -2), 'i').test(selector)
        ? `"${selector}": a dialog is selected by its own class, never by its role.`
        : SHARED_COMPONENT_MESSAGE,
  },
];
/**
 * A class selector for any of `names`, outside `:not()`. Excepted: pseudo-elements (a lining `::before` inherits
 * the corners) and `:not(.avatar-concentric)`, a card of the same class that holds no avatar.
 */
const classSelector = (names) =>
  `/(?<!:not\\()\\.(${names.join('|')})(?![\\w-])(?!:not\\(\\.avatar-concentric\\))(?![^,]*::)/`;
/** Any avatar class the shape lists name, as a lookahead body (the `classSelector` pattern). */
const AVATAR_SELECTOR = classSelector([
  AVATAR_NAMED,
  ...AVATAR_HOSTS_AND_STAGES,
  ...AVATAR_CONCENTRIC_BOXES,
]).slice(1, -1);
/** A Stylelint property list entry: a plain name or a `/regex/` string. */
/** Stylelint's own reading of a list entry: `/…/` or `/…/i` is a pattern, anything else a name. */
const matchesProperty = (entry, property) => {
  if (!entry.startsWith('/')) return entry === property;
  return entry.endsWith('/i')
    ? new RegExp(entry.slice(1, -2), 'i').test(property)
    : new RegExp(entry.slice(1, -1)).test(property);
};

/**
 * A hidden scrollbar leaves no cue that a row scrolls, so only the shared sideways scroller
 * (`inline-scroller`, inlineScroller.css) hides one: it fades the edges that have more content.
 */
const INLINE_SCROLLER_SHEET = 'packages/web/src/components/inlineScroller.css';
/**
 * The overlay stack's base (AppDialog.css adds zag's layer index to it). Every dialog and drawer
 * part reads it from its own element, so a declaration anywhere but tokens.css (`body`, `:root`, a
 * part class) sinks or lifts those overlays out of the stack.
 */
const OVERLAY_BASE = '--layer-overlay';
/** Properties no stylesheet declares; an override lifts one by filtering this list. */
const DISALLOWED_PROPERTIES = [
  '--avatar-corner-ratio',
  OVERLAY_BASE,
  'scrollbar-width',
  '/^--_press-/',
  'view-transition-name',
  'view-transition-class',
];
const PAGE_OVERLAY_SHEETS = [
  'packages/web/src/components/AppToaster.css',
  'packages/web/src/features/assistant/components/Assistant.css',
];
const propertyDisallowedMessage = (property) =>
  property.startsWith('view-transition-')
    ? 'Only the app-wide overlays (PAGE_OVERLAY_SHEETS) name a view transition group, with view-transition-class: page-overlay; React names the page (<ViewTransition name="page">) and app/pageTransition.css styles every group.'
    : property.startsWith('--_press-')
      ? 'Only components/press.css writes the private --_press-* properties; a key declares --press-* and its base rule reads --_press-*.'
      : property === OVERLAY_BASE
        ? 'Only theme/tokens.css declares --layer-overlay, the overlay stack base AppDialog.css reads.'
        : property === 'scrollbar-width'
          ? 'Only inlineScroller.css sets scrollbar-width: a row that scrolls sideways takes the inline-scroller class (INLINE_SCROLLER_CLASS), which hides the scrollbar and fades the edges with more content.'
          : 'config/avatarShape.ts publishes the avatar corner ratio.';
/** `property-disallowed-list` with every disallowed property except `allowed`, one message. */
const propertyDisallowedRule = (...allowed) => [
  DISALLOWED_PROPERTIES.filter((property) => !allowed.includes(property)),
  { message: propertyDisallowedMessage },
];

/**
 * The sheet shell's own stylesheets: Ark's drawer (AppDialog), BottomSheet, PanelDialog and
 * PickerSheet. DrawingToolbar.css is not one: it also lays out the drawing page.
 */
const SHEET_SHELL_SHEETS = [
  'packages/web/src/components/AppDialog.css',
  'packages/web/src/components/BottomSheet.css',
  'packages/web/src/components/PanelDialog.css',
  'packages/web/src/components/PickerSheet.css',
];

/**
 * The one press implementation (docs/DESIGN.md「按键」): only press.css selects `:active` and
 * `[data-press]`, and only it writes the private `--_press-*` properties.
 */
const PRESS_SHEET = 'packages/web/src/components/press.css';
/** The page change's one sheet: the only one that selects ::view-transition-*. */
const PAGE_TRANSITION_SHEET = 'packages/web/src/app/pageTransition.css';
const PRESS_PRIVATE = '/^--_press-/';
/**
 * A key paints in its base rule alone (the bare class, optionally after an element name: `.button`,
 * `a.button`), reading the press over its resting `--rest-*` values; any other rule naming the key
 * (variant, state, density, an ancestor) sets custom properties only, so no rule can shadow the press.
 * Pseudo-elements (the touch target's `::before`) are not the key. The key list is shared with the
 * content scan (components/pressKeys.mjs).
 */
/** Everything that moves a box: the press's sink and the hover's lift are press.css's alone. */
const SPATIAL = [
  'transform',
  'translate',
  'scale',
  'rotate',
  'zoom',
  'top',
  'bottom',
  '/^inset/',
  '/^margin-(top|bottom|block)/',
];
const PAINTED = [
  '/^background/',
  'color',
  'all',
  '/^transition/',
  '-webkit-text-fill-color',
  'box-shadow',
  'opacity',
  'filter',
  'backdrop-filter',
  '/^animation/',
  ...SPATIAL,
];
const PRESS_KEY_NAMES = PRESS_KEYS.join('|');
/** A key class anywhere in a compound (`button.spotmatch-symbol`, `.x.card-face`), a BEM modifier (`.spotmatch-symbol--wrong`) counting as the key. */
const KEY_CLASS = `\\.(?:${PRESS_KEY_NAMES})(?:--[\\w-]+)?(?![\\w-])`;
/** A rule whose subject is a key (not an ancestor, a pseudo-element or a `:not()`) and that is not the key's base rule. */
/** One selector-list character, a parenthesised group counting as one, so `:is(a, b)` is not a list. */
/** A parenthesised group, one level of nesting inside it (`:not(:is(…))`, `:has(> a:not(b))`, as main writes). */
const GROUP = '\\((?:[^()]|\\([^()]*\\))*\\)';
const SELECTOR_CHAR = `(?:${GROUP}|[^,()])`;
const PRESS_KEY_BARE = `^(?:${SELECTOR_CHAR}*,)*(?!\\s*[a-z]*\\.(?:${PRESS_KEY_NAMES})\\s*(,|$))${SELECTOR_CHAR}*?(?<!:(?:not|has)\\([^)]*)${KEY_CLASS}(?![^\\s>+~,]*::)(?:${GROUP}|[^\\s>+~,()])*\\s*(,|$)`;
/** The same, the key named inside an `:is()` / `:where()` of the subject (`:where(.button)[…]`, as BottomSheet.css writes its own). */
const PRESS_KEY_WRAPPED = `^(?:${SELECTOR_CHAR}*,)*${SELECTOR_CHAR}*?:(?:is|where)\\((?:[^()]|\\([^()]*\\))*?${KEY_CLASS}(?:[^()]|\\([^()]*\\))*\\)(?![^\\s>+~,]*::)(?:${GROUP}|[^\\s>+~,()])*\\s*(,|$)`;
const PRESS_KEY_NON_BASE = `(?:${PRESS_KEY_BARE}|${PRESS_KEY_WRAPPED})`;
/** The hover lift is press.css's (`--_press-lift`): no hover rule moves anything itself. */
const HOVER_SPATIAL = [
  ...SPATIAL,
  'left',
  'right',
  '/^margin/',
  '/^(letter|word)-spacing$/',
  '/^padding/',
  '/^border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-width)?$/',
  '/^(min-|max-)?(width|height|(block|inline)-size)$/',
];
const HOVER_SELECTOR = '(?<!:not\\([^)]*):hover(?![\\w-])';
/** A `/regex/` key's body. */
const keyBody = (key) => (key.startsWith('/') ? key.slice(1, -1) : key);
/** One key that matches only when every body matches, in either order and on any line. */
const allOf = (...bodies) => `/^${bodies.map((body) => `(?=[\\s\\S]*?${body})`).join('')}/`;
const union = (...lists) => [...new Set(lists.flat())];
/**
 * Stylelint applies the first key a selector matches, so a selector that matches several checks
 * gets one key carrying all their lists, ordered before the single checks.
 */
const withPressChecksBodies = [
  [[PRESS_KEY_NON_BASE, HOVER_SELECTOR], union(PAINTED, HOVER_SPATIAL)],
  [[PRESS_KEY_NON_BASE], PAINTED],
  [[HOVER_SELECTOR], HOVER_SPATIAL],
];
const withPressChecks = (keys) => {
  const press = withPressChecksBodies;
  const entries = Object.entries(keys);
  return Object.fromEntries([
    ...entries.flatMap(([key, props]) =>
      press.map(([bodies, pressProps]) => [
        allOf(keyBody(key), ...bodies),
        union(props, pressProps),
      ]),
    ),
    ...press.map(([bodies, pressProps]) => [allOf(...bodies), pressProps]),
    ...entries,
  ]);
};
const PRESS_MESSAGE_PREFIX = 'docs/DESIGN.md「按键」: ';
const PAGE_TRANSITION_MESSAGE =
  'Only app/pageTransition.css styles the page change (::view-transition-*, :active-view-transition, :active-view-transition-type()); a sheet that needs its own group names it in PAGE_OVERLAY_SHEETS and the page transition sheet styles it.';

/**
 * Pseudo-classes owned by one sheet: `:active` by press.css (`press`), the view transition state
 * classes by pageTransition.css (`pageTransition`). Each sheet lifts only its own ban.
 */
function pseudoClassRule({ press, pageTransition }) {
  return [
    [...(press ? ['active'] : []), ...(pageTransition ? ['/^active-view-transition/'] : [])],
    {
      message: (pseudoClass) =>
        pseudoClass.startsWith(':active-view-transition')
          ? PAGE_TRANSITION_MESSAGE
          : `${PRESS_MESSAGE_PREFIX}only components/press.css selects :active; a key declares --press-*.`,
    },
  ];
}
/** Whether a press or hover check (withPressChecks) is what `selector { property }` broke. */
const breaksPressCheck = (selector, property) =>
  withPressChecksBodies.some(
    ([bodies, props]) =>
      bodies.every((body) => new RegExp(body).test(selector)) &&
      props.some((prop) => matchesProperty(prop, property)),
  );

/** The avatar shape and header band checks (`rule-selector-property-disallowed-list` keys). */
const SHAPE_CHECKS = {
  // Stylelint applies the first key a selector matches, so one that names both a header
  // and an avatar class, in either order and on any line, is checked against both lists here.
  [`/^(?=[\\s\\S]*?${HEADER_SUBJECT})(?=[\\s\\S]*?${AVATAR_SELECTOR})/`]: [
    ...SHAPING,
    ...HEADER_BLOCK_PROPS,
  ],
  [classSelector([AVATAR_NAMED])]: SHAPING,
  [classSelector(AVATAR_HOSTS_AND_STAGES)]: SHAPING,
  [classSelector(AVATAR_CONCENTRIC_BOXES)]: SHAPING,
  [KEYFRAME_SELECTOR]: SHAPING,
  [`/${HEADER_SUBJECT}/`]: HEADER_BLOCK_PROPS,
};
/**
 * `keys` plus the dialog layer check (DIALOG_PART_SUBJECT): Stylelint applies the first key a
 * selector matches, so a dialog part subject that another key also matches gets one key carrying
 * both lists, ordered before the single checks.
 */
const withDialogLayerCheck = (keys) => {
  const entries = Object.entries(keys);
  return Object.fromEntries([
    ...entries.map(([key, props]) => [
      allOf(keyBody(key), DIALOG_PART_SUBJECT),
      union(props, DIALOG_LAYER_PROPS),
    ]),
    ...entries,
    [`/${DIALOG_PART_SUBJECT}/`, DIALOG_LAYER_PROPS],
  ]);
};
const isDialogLayerBreak = (selector, property) =>
  DIALOG_LAYER_PROPS.some((prop) => matchesProperty(prop, property)) &&
  new RegExp(DIALOG_PART_SUBJECT).test(selector);
/**
 * `rule-selector-property-disallowed-list`: the press and hover checks everywhere, the avatar
 * shape and header band checks unless the sheet owns the shape (`shapes: false`), and the dialog
 * layer check unless the sheet stacks the overlays (`dialogLayer: false`, AppDialog.css).
 */
function selectorPropertyRule({ shapes = true, dialogLayer = true } = {}) {
  const keys = shapes ? SHAPE_CHECKS : {};
  return [
    withPressChecks(dialogLayer ? withDialogLayerCheck(keys) : keys),
    {
      // The property names the rule it broke; one in a press list and a shape or band list (`all`, `padding-top`) gets the press message, which names the others.
      message: (selector, property) =>
        isDialogLayerBreak(selector, property)
          ? `"${selector} { ${property} }": dialogs and drawers stack in AppDialog.css alone (one --layer-overlay base plus zag's --layer-index); a part a primitive passes to AppDialog (components/dialogParts.mjs) or a [data-part] sets no z-index elsewhere. If this rule also names a key, an avatar or a header, those rules apply too.`
          : breaksPressCheck(selector, property)
            ? `${PRESS_MESSAGE_PREFIX}"${selector} { ${property} }": a key paints in its base rule alone and other rules set --rest-* / --press-*; no hover rule moves anything (the lift is press.css's). If this rule also names an avatar or a header, its shape and band rules apply too.`
            : HEADER_BLOCK_PROPS.some((prop) => matchesProperty(prop, property))
              ? `"${selector} { ${property} }": a page header takes its height and top inset from the page-header-band class (HeaderSurface.css) and sets only padding-inline itself.`
              : `"${selector} { ${property} }": the avatar shape has one source: Avatar sets its corners, hosts cut nothing, boxes add the avatar-concentric class, and no keyframe animates corners, clip-path or masks (an animation outranks every declaration).`,
    },
  ];
}

export default {
  ignoreFiles: ['**/dist/**'],
  plugins: ['stylelint-declaration-strict-value', 'stylelint-value-no-unknown-custom-properties'],
  reportNeedlessDisables: true,
  reportInvalidScopeDisables: true,
  rules: {
    'scale-unlimited/declaration-strict-value': [
      [
        '/color$/',
        'fill',
        'stroke',
        'background',
        '/radius$/',
        'z-index',
        '/^(margin|padding)/',
        '/gap$/',
        'font-size',
        'font-weight',
        'font-family',
        'line-height',
        'box-shadow',
      ],
      {
        // `border: 1px solid #ddd` is checked as its `border-color`.
        expandShorthand: true,
        ignoreValues: [
          '0',
          'auto',
          'none',
          'inherit',
          'initial',
          'unset',
          'currentColor',
          'transparent',
          'normal',
          // The plugin splits a comma-separated layer list (shadows, backgrounds) on spaces: a
          // token or a function followed by the comma is still a token or a function.
          '/^(var|[a-z-]+)\\(.*\\),$/',
          // Box-shadow's keyword.
          'inset',
          // CSS system colors, used under `forced-colors`.
          '/^(Canvas|CanvasText|LinkText|Highlight|HighlightText|ButtonFace|ButtonText|ButtonBorder|GrayText|Field|FieldText|Mark|MarkText|AccentColor|AccentColorText)$/',
        ],
      },
    ],
    // A sheet's own custom property holds a design value too: `--r: 13px` is a raw length. The
    // strict-value plugin skips custom properties, so their values may carry no unit at all —
    // lengths, angles and times come from tokens (`--r: var(--radius-control)`).
    // Motion is timed by tokens alone (docs/DESIGN.md「动效」): no transition or animation
    // declaration writes a duration or delay of its own (`var(--duration-fast)`, never `100ms`).
    'declaration-property-unit-allowed-list': [{ '/^--/': [], '/^(animation|transition)/': [] }],
    // A line height is a unitless ratio, so a box that inherits it keeps its proportion: its size's
    // paired `--line-*` token, a bare number (`1`, the glyph's own box) or `normal`, never a
    // length (docs/DESIGN.md Typography).
    'declaration-property-value-allowed-list': {
      'line-height': ['/^var\\(--line-[a-z0-9-]+\\)$/', '/^\\d+(\\.\\d+)?$/', 'normal'],
    },
    // Literal colors anywhere in a value (gradients, text-shadow, filters): colors come from tokens.
    'color-no-hex': true,
    'color-named': 'never',
    'function-disallowed-list': [
      'rgb',
      'rgba',
      'hsl',
      'hsla',
      'hwb',
      'lab',
      'lch',
      'oklab',
      'oklch',
      'color',
    ],
    'csstools/value-no-unknown-custom-properties': [
      true,
      {
        importFrom: [
          ...globSync('packages/web/src/**/*.css', { cwd: ROOT }).map((file) => join(ROOT, file)),
          await publishedProperties(),
        ],
      },
    ],
    'at-rule-allowed-list': [
      'media',
      'keyframes',
      'supports',
      'container',
      'import',
      'starting-style',
      // Registers a custom property's type (`--avatar-inset` is a length).
      'property',
    ],
    'rule-selector-property-disallowed-list': selectorPropertyRule(),
    'selector-disallowed-list': sharedComponentRule([]),
    'selector-pseudo-class-disallowed-list': pseudoClassRule({ press: true, pageTransition: true }),
    'selector-attribute-name-disallowed-list': attributeNameRule(),
    // The page change is drawn in one sheet (app/pageTransition.css): no other sheet styles a view
    // transition group or its images, or selects the view transition state (pseudoClassRule).
    'selector-pseudo-element-disallowed-list': [
      ['/^view-transition/'],
      { message: PAGE_TRANSITION_MESSAGE },
    ],
    // Flat rules only: a nested `&[...]` hides its subject from the selector checks above.
    'max-nesting-depth': [
      0,
      { ignoreAtRules: ['media', 'supports', 'container', 'starting-style'] },
    ],
    // A pressed look is press.css's: no class names a press state (`is-pressed`, `card-pressing`).
    'selector-class-pattern': [
      '^(?!(.*-)?(is-)?press(ed|ing)(-|$)).+$',
      {
        message: `${PRESS_MESSAGE_PREFIX}a pressed look is press.css's; no class names a press state.`,
      },
    ],
    'property-disallowed-list': propertyDisallowedRule(),
    'declaration-property-value-disallowed-list': valueReadRule(),
    'media-feature-name-value-allowed-list': windowMediaRule(),
  },
  overrides: [
    {
      // Admin is a desktop console with its own layout breakpoints, outside the player window classes.
      files: ['packages/web/src/routes/admin/**/*.css'],
      rules: { 'media-feature-name-value-allowed-list': null },
    },
    ...Object.entries(WINDOW_MEDIA_THRESHOLDS).map(([file, threshold]) => ({
      files: [file],
      rules: { 'media-feature-name-value-allowed-list': windowMediaRule(threshold) },
    })),
    {
      // The admin grid spans by a class family (`admin-span-*`); admin has no keys.
      files: ['packages/web/src/routes/admin/admin.css'],
      rules: {
        'selector-attribute-name-disallowed-list': attributeNameRule({ classAttribute: false }),
      },
    },
    {
      files: [PRESS_SHEET],
      rules: {
        'selector-pseudo-class-disallowed-list': pseudoClassRule({
          press: false,
          pageTransition: true,
        }),
        'selector-attribute-name-disallowed-list': attributeNameRule({
          press: false,
          classAttribute: false,
        }),
        'selector-disallowed-list': sharedComponentRule([], { pressSheet: true }),
        'property-disallowed-list': propertyDisallowedRule(PRESS_PRIVATE),
      },
    },
    {
      files: [TOKEN_SHEET],
      rules: {
        'at-rule-allowed-list': ['font-face', 'property'],
        'scale-unlimited/declaration-strict-value': null,
        'declaration-property-unit-allowed-list': null,
        'color-no-hex': null,
        'color-named': null,
        'function-disallowed-list': null,
        'selector-disallowed-list': [['/^(?!:root$)/'], { splitList: true }],
        'property-disallowed-list': propertyDisallowedRule(OVERLAY_BASE),
        'declaration-property-value-disallowed-list': valueReadRule({
          exempt: ['rawRadius', 'rawDuration', 'bareHeader', 'bandAsSize'],
        }),
      },
    },
    {
      // The document reset: every button and field starts from the same box.
      files: ['packages/web/src/global.css'],
      rules: { 'selector-disallowed-list': sharedComponentRule([], { reset: true }) },
    },
    ...Object.entries(SHARED_COMPONENT_CLASSES).map(([file, names]) => ({
      files: [file],
      rules: {
        'selector-disallowed-list': sharedComponentRule(names, {
          fieldOwner: FIELD_SHEETS.includes(file),
        }),
      },
    })),
    ...Object.entries(ART_SHEETS).map(([file, prefix]) => ({
      files: [file],
      rules: { 'selector-class-pattern': `^${prefix}(-[a-z0-9]+)*$` },
    })),
    {
      files: [PAGE_TRANSITION_SHEET],
      rules: {
        'selector-pseudo-element-disallowed-list': null,
        'selector-pseudo-class-disallowed-list': pseudoClassRule({
          press: true,
          pageTransition: false,
        }),
      },
    },
    {
      // The app-wide overlays stay above a page push as their own groups (app/pageTransition.css).
      files: PAGE_OVERLAY_SHEETS,
      rules: {
        'property-disallowed-list': propertyDisallowedRule(
          'view-transition-name',
          'view-transition-class',
        ),
      },
    },
    {
      // The shared sideways scroller hides its scrollbar here alone (INLINE_SCROLLER_SHEET).
      files: [INLINE_SCROLLER_SHEET],
      rules: { 'property-disallowed-list': propertyDisallowedRule('scrollbar-width') },
    },
    {
      // Avatar owns its shape: its corners and the fallback's mask are declared here alone.
      files: [AVATAR_SHEET, AVATAR_CONCENTRIC_SHEET],
      rules: {
        // Its shape is its own; the press, hover and dialog layer checks still hold.
        'rule-selector-property-disallowed-list': selectorPropertyRule({ shapes: false }),
        'declaration-property-value-disallowed-list': valueReadRule({ exempt: ['avatarRatio'] }),
      },
    },
    {
      // A sheet lifts off the bottom edge at one breakpoint, resolved in JS (sheetSize.ts
      // isSheetDocked); the sheet shell's own stylesheets (SHEET_SHELL_SHEETS) keep no copy of
      // it, in the prefix or the range syntax (Media Queries Level 4).
      files: SHEET_SHELL_SHEETS,
      rules: {
        'media-feature-name-disallowed-list': [
          ['/^(min-|max-)?(device-)?width$/i'],
          { message: 'components/sheetSize.ts isSheetDocked owns the sheet breakpoint.' },
        ],
      },
    },
    {
      // Dialogs and drawers stack here alone (OVERLAY_LAYER_READ, DIALOG_PART_SUBJECT).
      files: [APP_DIALOG_SHEET],
      rules: {
        'selector-attribute-name-disallowed-list': attributeNameRule({ dialogParts: false }),
        'rule-selector-property-disallowed-list': selectorPropertyRule({ dialogLayer: false }),
        'declaration-property-value-disallowed-list': valueReadRule({ exempt: ['overlayLayer'] }),
      },
    },
    {
      // The header band pairs its height with the inset padding here alone (BAND_AS_SIZE).
      files: ['packages/web/src/components/HeaderSurface.css'],
      rules: {
        'declaration-property-value-disallowed-list': valueReadRule({ exempt: ['bandAsSize'] }),
      },
    },
  ],
};
