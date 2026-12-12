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
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The repository root: globs and imports resolve from here, whatever the working directory. */
const ROOT = fileURLToPath(new URL('.', import.meta.url));

import { createJiti } from 'jiti';

/** The theme's token sheet: the one place raw design values are written. */
const TOKEN_SHEET = 'packages/web/src/theme/tokens.css';

/**
 * Custom properties the app publishes from TypeScript, read from their sources: the palette's
 * adopted stylesheet (`--color-*`, `--report-*`), on the document root at start-up
 * (`--avatar-corner-ratio`, the script-timed
 * `--duration-*`) and on the gacha pages'
 * roots (`--gacha-*`, the pack stage's `applyPackPalette`).
 */
async function publishedProperties() {
  const jiti = createJiti(import.meta.url, {
    // The web client's `@/` import alias (packages/web/tsconfig.json `paths`).
    alias: { '@/': join(ROOT, 'packages/web/src/') },
  });
  const { colorCustomProperties } = await jiti.import('./packages/web/src/theme/colors.ts');
  const { applyAvatarShapeTokens } = await jiti.import('./packages/web/src/config/avatarShape.ts');
  const { applyMotionTokens } = await jiti.import('./packages/web/src/theme/motion.ts');
  const customProperties = { ...colorCustomProperties() };
  const root = { style: { setProperty: (name, value) => (customProperties[name] = value) } };
  applyAvatarShapeTokens(root);
  applyMotionTokens(root);
  const { applyPackPalette } = await jiti.import(
    './packages/web/src/features/gacha/gachaPalette.ts',
  );
  applyPackPalette(root);
  return { customProperties };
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
  'packages/web/src/components/FieldShortcut.css': ['field-shortcut'],
  'packages/web/src/components/GameRules.css': ['game-rules[\\w-]*'],
  'packages/web/src/components/GameSettings.css': ['game-settings[\\w-]*'],
  'packages/web/src/components/GameStatsPanel.css': ['game-stats[\\w-]*'],
  'packages/web/src/components/HeaderSurface.css': ['page-header-band', 'page-header-surface'],
  'packages/web/src/components/IndeterminateProgressBar.css': ['indeterminate-progress[\\w-]*'],
  'packages/web/src/components/inlineScroller.css': ['inline-scroller'],
  'packages/web/src/components/LoadingScreen.css': ['loading-screen[\\w-]*'],
  'packages/web/src/components/MediaViewer.css': ['media-viewer[\\w-]*'],
  'packages/web/src/components/NumPad.css': ['numpad[\\w-]*'],
  'packages/web/src/components/OptionRow.css': ['option-row[\\w-]*'],
  'packages/web/src/components/PaperboardPanel.css': ['paperboard-panel'],
  'packages/web/src/components/Pressable.css': ['pressable'],
  'packages/web/src/components/Radio.css': ['radio'],
  'packages/web/src/components/RolePortrait.css': ['role-portrait'],
  'packages/web/src/components/ScreenHeader.css': ['screen-header[\\w-]*'],
  'packages/web/src/components/SectionHeading.css': ['section-heading[\\w-]*'],
  'packages/web/src/components/SeatDot.css': ['seat-dot[\\w-]*'],
  'packages/web/src/components/Spinner.css': ['spinner'],
  'packages/web/src/components/Stepper.css': ['stepper[\\w-]*'],
  'packages/web/src/components/Switch.css': ['switch'],
  'packages/web/src/components/Tabs.css': ['tab', 'tab-label', 'tab-list', 'tab-panel', 'tabs'],
  'packages/web/src/components/TextField.css': ['text-field[\\w-]*'],
  'packages/web/src/features/room/components/RoomStagePanel.css': ['room-stage-panel[\\w-]*'],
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
 * restyles them as surely as `.button` does. A native button is styled by its own class (`button.home-card`).
 */
const BUTTON_ELEMENT_SELECTOR = '/(?<![\\w\'"=.#-]|:not\\([^)]*)button(?![\\w.-])/';
/**
 * The native field elements and their parts outside `:not()`: they render only inside the field
 * components (TextField, TextArea, Select, Checkbox, Radio, Switch), whose sheets alone style
 * them. Besides the elements (and a select's `option`/`optgroup`): an input picked by its `type`
 * attribute alone (`.x [type=checkbox]`) and the field pseudo-elements (`::placeholder`, the
 * select's `::picker(select)`, `::picker-icon`, `::checkmark`).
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
 * Ark's dialog and drawer parts by their scope attribute: AppDialog renders every one, so a
 * `[data-scope=dialog]` selector restyles them (and can lift one out of the stack) as surely as
 * `.app-dialog-positioner` does. Only the sheet that owns the app-dialog classes selects them;
 * excluding them (`:not([data-scope=dialog])`) is allowed, as for the shared classes.
 */
const ARK_DIALOG_SCOPE_SELECTOR = '/(?<!:not\\([^)]*)\\[data-scope=[\'"]?(dialog|drawer)[\'"]?\\]/';
const sharedComponentRule = (ownedNames, { reset = false, fieldOwner = false } = {}) => [
  [
    ...(ownedNames.includes(APP_DIALOG_CLASSES) ? [] : [ARK_DIALOG_SCOPE_SELECTOR]),
    componentSelector(
      Object.values(SHARED_COMPONENT_CLASSES)
        .flat()
        .filter((name) => !ownedNames.includes(name)),
    ),
    ...(ownedNames.includes('button') || reset ? [] : [BUTTON_ELEMENT_SELECTOR]),
    ...(fieldOwner || reset ? [] : FIELD_ELEMENT_SELECTORS),
  ],
  { splitList: true, message: SHARED_COMPONENT_MESSAGE },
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
const matchesProperty = (entry, property) =>
  entry.startsWith('/') ? new RegExp(entry.slice(1, -1)).test(property) : entry === property;

/**
 * A hidden scrollbar leaves no cue that a row scrolls, so only the shared sideways scroller
 * (`inline-scroller`, inlineScroller.css) hides one: it fades the edges that have more content.
 */
const INLINE_SCROLLER_SHEET = 'packages/web/src/components/inlineScroller.css';
/** Properties no stylesheet declares; an override lifts one by filtering this list. */
const DISALLOWED_PROPERTIES = ['--avatar-corner-ratio', 'scrollbar-width'];
const propertyDisallowedMessage = (property) =>
  property === 'scrollbar-width'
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
    'rule-selector-property-disallowed-list': [
      {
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
      },
      {
        // The two lists share no property, so the property names the rule it broke.
        message: (selector, property) =>
          HEADER_BLOCK_PROPS.some((prop) => matchesProperty(prop, property))
            ? `"${selector} { ${property} }": a page header takes its height and top inset from the page-header-band class (HeaderSurface.css) and sets only padding-inline itself.`
            : `"${selector} { ${property} }": the avatar shape has one source: Avatar sets its corners, hosts cut nothing, boxes add the avatar-concentric class, and no keyframe animates corners, clip-path or masks (an animation outranks every declaration).`,
      },
    ],
    'selector-disallowed-list': sharedComponentRule([]),
    'property-disallowed-list': propertyDisallowedRule(),
    'declaration-property-value-disallowed-list': valueReadRule(),
  },
  overrides: [
    {
      files: [TOKEN_SHEET],
      rules: {
        'scale-unlimited/declaration-strict-value': null,
        'declaration-property-unit-allowed-list': null,
        'color-no-hex': null,
        'color-named': null,
        'function-disallowed-list': null,
        'selector-disallowed-list': [['/^(?!:root$)/'], { splitList: true }],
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
      // The shared sideways scroller hides its scrollbar here alone (INLINE_SCROLLER_SHEET).
      files: [INLINE_SCROLLER_SHEET],
      rules: { 'property-disallowed-list': propertyDisallowedRule('scrollbar-width') },
    },
    {
      // Avatar owns its shape: its corners and the fallback's mask are declared here alone.
      files: [AVATAR_SHEET, AVATAR_CONCENTRIC_SHEET],
      rules: {
        'rule-selector-property-disallowed-list': null,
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
      // Dialogs and drawers stack here alone (OVERLAY_LAYER_READ).
      files: [APP_DIALOG_SHEET],
      rules: {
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
