import path from 'node:path';

import js from '@eslint/js';
import reactPlugin from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import testingLibrary from 'eslint-plugin-testing-library';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import {
  DIALOG_PART_CLASSES,
  DIALOG_PRIMITIVES,
} from './packages/web/src/components/dialogParts.mjs';
import { PRESS_SELECTORS } from './packages/web/src/components/pressSelectors.mjs';

/** Deprecated identifiers — prevent regression after bulk renames. */
const RENAMED_IDENTIFIER_SELECTORS = [
  { selector: "Identifier[name='roomNumber']", message: "Renamed → 'roomCode'" },
  { selector: "Identifier[name='seatNumber']", message: "Renamed → 'seat'" },
  { selector: "Identifier[name='hostId']", message: "Renamed → 'hostUserId'" },
  { selector: "Identifier[name='pityTriggered']", message: "Renamed → 'isPityTriggered'" },
  {
    selector: "Identifier[name='uid']",
    message: "Renamed → 'userId' (or 'id' for User entity)",
  },
];

const TEST_ID_ONLY_MESSAGE =
  'E2E locates elements only through getByTestId(TESTIDS.x); assert visible copy on the located element.';

/** E2E locators: test ids from the TESTIDS registry only. */
const E2E_LOCATOR_SELECTORS = [
  {
    selector:
      'CallExpression[callee.property.name=/^getBy(Text|Role|Label|Placeholder|AltText|Title)$/]',
    message: TEST_ID_ONLY_MESSAGE,
  },
  { selector: "CallExpression[callee.property.name='locator']", message: TEST_ID_ONLY_MESSAGE },
  {
    selector: "CallExpression[callee.property.name='getByTestId'][arguments.0.type='Literal']",
    message: TEST_ID_ONLY_MESSAGE,
  },
  {
    selector:
      "CallExpression[callee.property.name='getByTestId'][arguments.0.type='TemplateLiteral'][arguments.0.expressions.length=0]",
    message: TEST_ID_ONLY_MESSAGE,
  },
];

const BUDGET_MESSAGE =
  'E2E wait budgets are named constants in e2e/helpers/budgets.ts; a UI assertion uses the default (UI_SETTLE_MS).';
const SWALLOW_MESSAGE =
  'A rejection handler that ignores its error swallows the failure; let it fail, or handle the error it receives.';

/**
 * E2E waits: the numbers live in e2e/helpers/budgets.ts, failures are never swallowed, and
 * pages come only from the fixture factories (e2e/fixtures), which install the command-frame
 * observation before the first navigation.
 */
const E2E_BUDGET_SELECTORS = [
  {
    selector: 'Property[key.name=/^timeout$|Ms$|MS$/] > Literal[raw=/^\\d/]',
    message: BUDGET_MESSAGE,
  },
  {
    selector: 'Property[key.name=/^timeout$|Ms$|MS$/] > BinaryExpression',
    message: BUDGET_MESSAGE,
  },
  {
    selector: 'AssignmentPattern[left.name=/[Tt]imeout|Ms$|MS$/] > Literal.right',
    message: BUDGET_MESSAGE,
  },
  { selector: 'VariableDeclarator[id.name=/_MS$/] > Literal.init', message: BUDGET_MESSAGE },
  {
    selector: 'VariableDeclarator[id.name=/_MS$/] > BinaryExpression.init',
    message: BUDGET_MESSAGE,
  },
  {
    selector: "CallExpression[callee.property.name='waitForTimeout'] > Literal",
    message: BUDGET_MESSAGE,
  },
  {
    // The night-driver waits keep a timeout parameter only so contract tests can inject a
    // small one; callers in e2e/ pass none.
    selector:
      'CallExpression[callee.name=/^(waitForRoleTurn|waitForStepAndSettle|waitForRoomStep|waitForNightEnd)$/] > Literal[raw=/^\\d/]',
    message: BUDGET_MESSAGE,
  },
];
const E2E_SWALLOW_SELECTORS = [
  {
    selector:
      "CallExpression[callee.property.name='then'][arguments.length=2][arguments.1.params.length=0]",
    message: SWALLOW_MESSAGE,
  },
  {
    selector: "CallExpression[callee.property.name='catch'][arguments.0.params.length=0]",
    message: SWALLOW_MESSAGE,
  },
];
const E2E_PAGE_FACTORY_SELECTORS = [
  {
    selector:
      "CallExpression[callee.property.name=/^(newContext|newPage)$/][callee.object.name='browser']",
    message:
      'Open contexts and pages through the fixture factories (e2e/fixtures/app.fixture.ts) so their command frames are observed.',
  },
];
const E2E_WAIT_SELECTORS = [
  ...E2E_BUDGET_SELECTORS,
  ...E2E_SWALLOW_SELECTORS,
  ...E2E_PAGE_FACTORY_SELECTORS,
];

// =========================================================================
// UI drift lock (docs/ui-drift-lock plan §3): community rules only, existing problems recorded
// in eslint-suppressions.json (ESLint bulk suppressions).
// =========================================================================

const INLINE_STYLE_MESSAGE =
  "Inline styles carry only custom properties ('--name'); write the declaration in the component stylesheet with theme tokens.";
const DOM_STYLE_MESSAGE =
  'Script sets only custom properties (style.setProperty with a --name); write the declaration in the stylesheet.';

const PAGE_CHANGE_MESSAGE =
  'The page change has one boundary (<ViewTransition name="page"> in app/AppRoot.tsx) and one place that types it (addTransitionType in app/pageTransition.ts); React Router\'s viewTransition and document.startViewTransition start a second one. See docs/DESIGN.md「Page changes」.';

/** The other ways to start a view transition: React Router's opt-in and the DOM call. */
const PAGE_CHANGE_SELECTORS = [
  { selector: "JSXAttribute[name.name='viewTransition']", message: PAGE_CHANGE_MESSAGE },
  {
    selector:
      ':matches(Property[key.name=/^(viewTransition|startViewTransition)$/], Property[key.value=/^(viewTransition|startViewTransition)$/])',
    message: PAGE_CHANGE_MESSAGE,
  },
  {
    selector:
      ':matches(MemberExpression[property.name="startViewTransition"], MemberExpression[computed=true][property.value="startViewTransition"])',
    message: PAGE_CHANGE_MESSAGE,
  },
];

/** Style writes outside the stylesheets: what reaches the page without passing Stylelint. */
const UI_STYLE_SELECTORS = [
  {
    selector:
      "JSXAttribute[name.name='style'] > JSXExpressionContainer > ObjectExpression > Property:not([key.value=/^--/])",
    message: INLINE_STYLE_MESSAGE,
  },
  {
    selector:
      "JSXAttribute[name.name='style'] > JSXExpressionContainer > ObjectExpression > SpreadElement",
    message: INLINE_STYLE_MESSAGE,
  },
  {
    selector:
      "JSXAttribute[name.name='style'] > JSXExpressionContainer > :not(ObjectExpression, JSXEmptyExpression)",
    message: `${INLINE_STYLE_MESSAGE} The value is an object literal written in place.`,
  },
  {
    selector: "AssignmentExpression > MemberExpression.left[object.property.name='style']",
    message: DOM_STYLE_MESSAGE,
  },
  {
    selector: "AssignmentExpression > MemberExpression.left[property.name='style']",
    message: DOM_STYLE_MESSAGE,
  },
  {
    selector:
      "CallExpression[callee.object.property.name='style'][callee.property.name='setProperty']:not([arguments.0.value=/^--/]):not([arguments.0.quasis.0.value.raw=/^--/])",
    message: DOM_STYLE_MESSAGE,
  },
  {
    selector: "CallExpression[callee.property.name='setAttribute'][arguments.0.value='style']",
    message: DOM_STYLE_MESSAGE,
  },
  // The press: keys carry data-press, a face Pressable wraps a key, inline styles never set it.
  ...PRESS_SELECTORS,
  // The page change: only the one boundary starts a view transition.
  ...PAGE_CHANGE_SELECTORS,
];

// A press that starts async work is a submit key (packages/web/src/components/keyPress.ts):
// `submit={key}` on a key of a page's `useKeyGroup` (components/keyGroup.tsx), or
// `commandSubmitKey` for a room command. A handler that fires the promise and forgets it
// (`void work()`) leaves the key pressable mid-request (double submissions) or drops focus.
const KEY_PRESS_MESSAGE =
  'A press that starts async work is a submit key: `submit={key}` in a useKeyGroup group (components/keyGroup.tsx), or commandSubmitKey (features/room/model/commandSubmitKey.ts) for a room command. The key is busy while its own work runs and the group is held (docs/DESIGN.md「按键」). Navigation (`void navigate(...)`) is exempt.';
const VOIDED_WORK =
  "UnaryExpression[operator='void'][argument.type='CallExpression']:not([argument.callee.name='navigate'])";
const KEY_PRESS_SELECTORS = [
  { selector: `JSXAttribute[name.name=/^on[A-Z]/] ${VOIDED_WORK}`, message: KEY_PRESS_MESSAGE },
  {
    selector: `VariableDeclarator[id.name=/^(handle|on)[A-Z]/] > :function ${VOIDED_WORK}`,
    message: KEY_PRESS_MESSAGE,
  },
  {
    selector: `FunctionDeclaration[id.name=/^(handle|on)[A-Z]/] ${VOIDED_WORK}`,
    message: KEY_PRESS_MESSAGE,
  },
];

/**
 * A panel's own tabs draw their bar with PanelDialogTabBar, in the panel's fixed tab row under the
 * heading (docs/DESIGN.md「浮层」): a TabList written inside a PanelDialog's content scrolls with
 * the body, or needs a sticky patch that leaves a gap above it. This catches it in the panel's own
 * file at lint time; TabList itself fails fast at render wherever it sits in a panel body.
 */
const PANEL_TAB_BAR_SELECTORS = [
  {
    selector:
      "JSXElement[openingElement.name.name='PanelDialog'] JSXOpeningElement[name.name='TabList']:not(:has(> JSXAttribute[name.name='scope']))",
    message:
      'A panel\'s own tab bar is PanelDialogTabBar (components/PanelDialog.tsx): it sits in the panel\'s fixed tab row, outside the scrolling body. Tabs of one section of the content pass scope="section".',
  },
];

/** The avatar's shape has one source (config/avatarShape.ts); see plan §3 P9. */
const AVATAR_RATIO_SELECTORS = [
  {
    selector:
      "Literal[value=/--avatar-corner-ratio/], TemplateElement[value.raw=/--avatar-corner-ratio/], Identifier[name='AVATAR_CORNER_RATIO_PROPERTY']",
    message: 'Only config/avatarShape.ts publishes the avatar corner ratio.',
  },
];
const AVATAR_DRAWING_SELECTORS = [
  {
    selector:
      'JSXOpeningElement[name.name=/^[a-z]/] > JSXAttribute[name.name=/^(src|srcSet|href|xlinkHref|poster)$/] Identifier[name=/avatarUrl/i]',
    message: 'Avatars reach the page only through <Avatar>.',
  },
  {
    // A renamed avatar URL would slip past the attribute check above.
    selector: 'ObjectPattern > Property[key.name=/^avatarUrl$/i]:not([shorthand=true])',
    message:
      'Keep the name avatarUrl when destructuring; avatars reach the page only through <Avatar>.',
  },
  {
    selector:
      "JSXAttribute[name.name=/^data-(framed|tile-border)$/] > JSXExpressionContainer:not(:has(CallExpression[callee.name='wearsFrame']))",
    message: 'Whether a tile wears a frame is read through wearsFrame().',
  },
];

/**
 * Images: a role's portrait reaches the page only through <RolePortrait>
 * (components/RolePortrait.tsx). Every other native <img> is registered here with what it draws,
 * so a new one is a reviewed decision rather than a second portrait implementation.
 */
const IMAGE_OWNERS = {
  'packages/web/preview/Gallery.tsx': 'local Playground screenshots of registered scenes',
  'packages/web/src/components/InkWash.tsx': 'decorative journal illustrations and printed scenery',
  'packages/web/src/components/RolePortrait.tsx': 'the one role-portrait image',
  'packages/web/src/components/avatar/Avatar.tsx': "a player's profile avatar",
  'packages/web/src/components/ChoiceCard.tsx': "a choice card's own illustration",
  'packages/web/src/components/GameCover.tsx':
    "a game's cover (its icon when it has none or fails), its failure logged",
  'packages/web/src/components/GameRules.tsx': "a game's cover art on its rules page",
  'packages/web/src/components/AppIcon.tsx':
    'the app icon (brand mark, loading screen, share card logo)',
  'packages/web/src/components/MediaViewer.tsx': 'a full-screen image the user opened',
  'packages/web/src/features/auth/WechatLoginEntry.tsx': 'the WeChat sign-in splash art',
  'packages/web/src/features/product/components/RewardStill.tsx':
    "a reward's still (frame, seat flair, entrance, pet) on pack cards and collection grids, its failure logged",
  'packages/web/src/features/room/components/identityReveal/IdentityRevealDialog.tsx':
    "the reveal card's scene picture",
  'packages/web/src/features/room/review/components/ReviewImageBlock.tsx': 'a review drawing',
  'packages/web/src/games/avalon/room/components/AvalonResultDialog.tsx': 'the result banner art',
  'packages/web/src/games/drawguess/room/DrawGuessRoomScreen.tsx': "the round's final drawing",
  'packages/web/src/games/drawbluff/room/stage/DrawbluffPictureFrame.tsx':
    'the drawing being guessed',
  'packages/web/src/games/forehead/components/ForeheadCardArt.tsx':
    "a card's picture (a placeholder of the same size when it fails, logged) and the 💩 mark",
  'packages/web/src/games/pictionary/room/components/PictionaryDrawingImage.tsx': 'a drawing',
  'packages/web/src/games/secrethitler/room/SecrethitlerActionSheet.tsx': 'policy card art',
  'packages/web/src/games/secrethitler/room/SecrethitlerRoomScreen.tsx': 'vote and policy art',
  'packages/web/src/games/spotmatch/room/SpotmatchPlayBoard.tsx': 'card symbol art',
  'packages/web/src/routes/bench/RewardThumbBench.tsx':
    "a frame's or pet's SVG still, shot by the reward-stills bake",
  'packages/web/src/routes/games/GameBox.tsx':
    "a game-picker box's entry art and its side and top faces, the entry art's failure logged",
  'packages/web/src/routes/home/HomePage.tsx': "the create card's illustration, failures logged",
};
/**
 * Image load mode: every image the client loads is a CORS load. Deploy builds serve assets from
 * the CDN origin, which echoes `Access-Control-Allow-Origin` for a request with an `Origin` header
 * and omits `Vary: Origin`, so a no-cors copy cached by one load breaks a later CORS load of the
 * same URL (a broken image). A JSX <img>, SVG <image> or <feImage> sets `crossOrigin="anonymous"`
 * (the app icon is <AppIcon>); no inline style draws a CSS url() image; script creates images
 * only through `createCorsImage` (utils/corsImage.ts), so the `Image` global is restricted below.
 * index.html is checked by contracts/imageLoadMode.contract.test.ts.
 */
const IMAGE_LOAD_MESSAGE =
  'Images load in CORS mode: <img crossOrigin="anonymous">, or createCorsImage() in script (utils/corsImage.ts).';
const IMAGE_LOAD_SELECTORS = [
  {
    selector:
      "JSXOpeningElement[name.name=/^(img|image|feImage)$/]:not(:has(JSXAttribute[name.name='crossOrigin'][value.value='anonymous']))",
    message: IMAGE_LOAD_MESSAGE,
  },
  {
    selector: "CallExpression[callee.property.name='createElement'][arguments.0.value='img']",
    message: IMAGE_LOAD_MESSAGE,
  },
  {
    // A CSS url() image loads no-cors. The avatar fallback's mask is exempt: mask-image is a CORS
    // load, and nothing else loads its asset.
    selector:
      "JSXAttribute[name.name='style'] Property:not([key.value='--avatar-mask']) :matches(TemplateElement[value.raw=/url\\(/], Literal[value=/url\\(/])",
    message: `${IMAGE_LOAD_MESSAGE} A CSS url() image loads no-cors: draw the picture as an element.`,
  },
];
const CORS_IMAGE_MODULE = 'packages/web/src/utils/corsImage.ts';
const FORBIDDEN_IMG_ELEMENT = {
  element: 'img',
  message:
    'Role portraits are <RolePortrait image={getRolePortrait(roleId)} /> (the reveal card: getRevealCardPortrait); any other image belongs in IMAGE_OWNERS (eslint.config.mjs) with what it draws.',
};

/**
 * Packages that write the page from values we hand them, each reachable only through its
 * adapter module (`null`: no adapter yet, every import is recorded debt).
 */
const PACKAGE_ADAPTERS = {
  '@ark-ui/react/color-picker': 'packages/web/src/features/drawing/components/DrawingToolbar.tsx',
  '@ark-ui/react/dialog': 'packages/web/src/components/AppDialog.tsx',
  '@ark-ui/react/drawer': 'packages/web/src/components/AppDialog.tsx',
  '@ark-ui/react/listbox': 'packages/web/src/components/AppListbox.tsx',
  '@ark-ui/react/portal': 'packages/web/src/components/AppDialog.tsx',
  '@ark-ui/react/qr-code': 'packages/web/src/features/room/components/RoomShareDialog.tsx',
  '@ark-ui/react/segment-group': 'packages/web/src/components/Tabs.tsx',
  '@ark-ui/react/tabs': 'packages/web/src/components/Tabs.tsx',
  '@dnd-kit/dom': 'packages/web/src/components/SortableList.tsx',
  '@dnd-kit/dom/sortable': 'packages/web/src/components/SortableList.tsx',
  '@dnd-kit/helpers': 'packages/web/src/components/SortableList.tsx',
  '@dnd-kit/react': 'packages/web/src/components/SortableList.tsx',
  '@dnd-kit/react/sortable': 'packages/web/src/components/SortableList.tsx',
  '@sentry/react': null,
  '@sentry/react/react-router': null,
  '@zumer/snapdom': 'packages/web/src/features/room/services/captureElementPng.ts',
  'pixi.js': null,
  'pixi.js/browser': null,
  'pixi.js/unsafe-eval': null,
  sonner: 'packages/web/src/components/AppToaster.tsx',
};
/**
 * The overlay containers (AppDialog, the BottomSheet shell, PanelDialog with its PanelSubpage). A
 * dialog holds no page title: a page's ScreenHeader h1 is the page's focus target (pageFocus.ts).
 */
const DIALOG_CONTAINERS = [
  'packages/web/src/components/AppDialog.tsx',
  'packages/web/src/components/BottomSheet.tsx',
  'packages/web/src/components/PanelDialog.tsx',
];
/** The sheet shell's only users: the three sheets and the drawing toolbar's tool sheets. */
const SHEET_HOSTS = [
  'packages/web/src/components/PickerSheet.tsx',
  'packages/web/src/components/InfoSheet.tsx',
  'packages/web/src/components/PanelDialog.tsx',
  'packages/web/src/features/drawing/components/DrawingToolbar.tsx',
];
const AVATAR_MODULES = [
  'packages/web/src/components/avatar/**',
  'packages/web/src/games/*/assets/roleAvatars.ts',
];

/**
 * Modules that build a room's actions. An action declares its confirmation
 * (`RoomAction.confirmation`) and the surface showing it presents the question: the action zone in
 * place, the menu in a dialog. Asking from inside `onPress` would always open a dialog.
 */
/**
 * The shared constructors that put a key in the lookup bar; a slot names a position, so only the
 * one constructor per lookup concept may set it (docs/room-action-zone-design.md §4.3).
 */
const LOOKUP_SLOT_BUILDERS = [
  'packages/web/src/features/room/model/RoomPlayerActions.ts',
  'packages/web/src/features/room/model/roundRecordAction.ts',
  'packages/web/src/features/room/review/roomReviewActions.ts',
  'packages/web/src/features/room/model/roomDirectoryActions.ts',
];

const ROOM_ACTION_MODELS = [
  'packages/web/src/games/*/room/*RoomAdapter.ts',
  'packages/web/src/games/*/room/*ActionModels.ts',
  'packages/web/src/games/*/room/**/*PlayerActions.ts',
  'packages/web/src/games/*/room/create*HostManagement.ts',
];

/**
 * React's view transition APIs, each owned by one module (VIEW_TRANSITION_OWNERS): the page
 * boundary and the page change type.
 */
const VIEW_TRANSITION_APIS = ['ViewTransition', 'addTransitionType'];
const VIEW_TRANSITION_OWNERS = {
  'packages/web/src/app/AppRoot.tsx': ['ViewTransition'],
  'packages/web/src/app/pageTransition.ts': ['addTransitionType'],
};

/**
 * `no-restricted-imports` for a web file, letting through its own adapted package, avatar sources
 * in an avatar module, `AppDialog` in a dialog shell or registered primitive and `BottomSheet` in
 * a sheet host; a room action model may not ask for a confirmation itself, only a lookup
 * constructor may set a lookup slot, and the shared assistant reads neither room UI nor any game.
 */
function restrictedImports({
  adapted = [],
  avatarModule = false,
  dialogPrimitive = false,
  sheetHost = false,
  roomActionModel = false,
  assistantModule = false,
  lookupSlotBuilder = false,
  dialogContainer = false,
  viewTransitionApis = [],
} = {}) {
  const restrictedViewTransitionApis = VIEW_TRANSITION_APIS.filter(
    (name) => !viewTransitionApis.includes(name),
  );
  return [
    'error',
    {
      paths: [
        ...Object.entries(PACKAGE_ADAPTERS)
          .filter(([name]) => !adapted.includes(name))
          .map(([name, adapter]) => ({
            name,
            message: adapter
              ? `Import ${name} only in ${adapter}; use what it exports.`
              : `${name} has no adapter module yet; add one and import it there.`,
          })),
        {
          name: 'react-router',
          importNames: ['useViewTransitionState'],
          message: PAGE_CHANGE_MESSAGE,
        },
        {
          name: 'react-dom/client',
          allowImportNames: ['createRoot'],
          message: 'Only createRoot: React DOM resource APIs insert <link>/<script> into the page.',
        },
        ...(restrictedViewTransitionApis.length === 0
          ? []
          : [
              {
                name: 'react',
                importNames: restrictedViewTransitionApis,
                message:
                  'The page change has one boundary (<ViewTransition name="page"> in app/AppRoot.tsx) and one place that types it (addTransitionType in app/pageTransition.ts); see docs/DESIGN.md「Page changes」.',
              },
            ]),
      ],
      patterns: [
        {
          // A shared component's sheet belongs to that component: render the component instead of
          // borrowing its skin. The surface sheets have no component; they are the skin.
          group: [
            '@/components/**/*.css',
            '!@/components/CardFace.css',
            '!@/components/PaperboardPanel.css',
            '!@/components/HeaderSurface.css',
          ],
          message: "A component's stylesheet is styled through that component; render it instead.",
        },
        ...(dialogContainer
          ? [
              {
                group: ['**/components/ScreenHeader', './ScreenHeader'],
                message:
                  "A dialog holds no page title: ScreenHeader's h1 is a page's focus target (features/navigation/pageFocus.ts).",
              },
            ]
          : []),
        ...(dialogPrimitive
          ? []
          : [
              {
                group: ['**/components/AppDialog', './AppDialog'],
                message:
                  'Build overlays from DecisionDialog, PickerSheet, InfoSheet or PanelDialog (docs/DESIGN.md#浮层); AppDialog parts are for the shells and DIALOG_PRIMITIVES.',
              },
            ]),
        ...(sheetHost
          ? []
          : [
              {
                group: ['**/components/BottomSheet', './BottomSheet'],
                // A sheet's children draw their own heading row's title with the shell's part.
                allowImportNames: ['SheetTitle'],
                message:
                  '挑选用 PickerSheet，看一眼用 InfoSheet，长内容/页签/表单用 PanelDialog，见 docs/DESIGN.md#浮层',
              },
            ]),
        ...(lookupSlotBuilder
          ? []
          : [
              {
                group: ['**/roomLookupSlot'],
                // Allow-list, not a name pattern: any export added to roomLookupSlot is a slot
                // constructor until it is listed here as a reader.
                allowImportNames: [
                  'LOOKUP_BAR_MAX_CELLS',
                  'LookupCellLabel',
                  'RoomLookupSlot',
                  'RoomLookupSlotKind',
                  'lookupAccessibleName',
                ],
                message:
                  'A lookup slot is set only by its shared constructor (buildViewIdentityButton, buildRoundRecordAction / buildRoundRecordHostAction, buildReviewBottomButton, and the room entries of roomDirectoryActions); see docs/room-action-zone-design.md §4.3.',
              },
            ]),
        ...(roomActionModel
          ? [
              {
                group: ['**/features/room/confirm'],
                importNames: ['confirmAction'],
                message:
                  'A room action declares its confirmation (RoomAction.confirmation); the action zone or the menu presents it (docs/room-action-zone-design.md).',
              },
            ]
          : []),
        ...(assistantModule
          ? [
              {
                group: [
                  '@/features/room/**',
                  '@/games/**',
                  '@game-judge/game-engine/games/**',
                  // The registry is the game-agnostic table of every game's declared routes.
                  '!@game-judge/game-engine/games/registry',
                ],
                message:
                  'The shared assistant knows no room UI and no game: a game supplies its GameAssistant through defineClientGameModule (packages/web/AGENTS.md).',
              },
              {
                // A `..` step leaves the assistant's own folder; outside code is named by alias.
                regex: '(^|/)\\.\\.(/|$)',
                message:
                  'The shared assistant reaches outside its folder only through @/ or package aliases, so the room and game bans see every import (packages/web/AGENTS.md).',
              },
            ]
          : []),
        ...(avatarModule
          ? []
          : [
              {
                group: ['**/assets/avatars/**'],
                message: 'Avatars reach the page only through <Avatar>.',
              },
              {
                group: ['**/avatar/avatarSources'],
                importNames: [
                  'getHandDrawnPortraitUrl',
                  'resolveAvatarSource',
                  'HAND_DRAWN_PORTRAITS',
                ],
                message: 'Avatars reach the page only through <Avatar>.',
              },
            ]),
      ],
    },
  ];
}

// Native form fields render only inside their shared components; everyone else uses those.
const FIELD_COMPONENT_MESSAGE =
  'Use the shared field component (components/TextField, TextArea, Checkbox, Radio or Switch); it owns the field look.';
const FORBIDDEN_FIELD_ELEMENTS = [
  { element: 'input', message: FIELD_COMPONENT_MESSAGE },
  { element: 'textarea', message: FIELD_COMPONENT_MESSAGE },
  {
    element: 'select',
    message:
      'A choice from a list is the shared components/Select (a pick sheet); no native <select> renders.',
  },
];
const FORBIDDEN_DIALOG_ELEMENT = {
  element: 'dialog',
  message:
    'Overlays are DecisionDialog, PickerSheet, InfoSheet or PanelDialog (docs/DESIGN.md#浮层), not a native <dialog>.',
};
/**
 * A DOM element made a dialog by hand (`role="dialog"`, `role="alertdialog"`, `aria-modal`) has
 * none of the shared shell's focus trap, backdrop, scroll lock or cascade rule. Ark sets these
 * attributes inside `AppDialog`'s surfaces; a component's `role` prop (DecisionDialog's) is not a
 * DOM attribute and passes.
 */
const DIALOG_ROLE_MESSAGE =
  'A dialog is DecisionDialog, PickerSheet, InfoSheet or PanelDialog on the shared shell (docs/DESIGN.md#浮层); do not mark an element as a dialog by hand.';
const DIALOG_ROLE_SELECTORS = [
  {
    selector:
      "JSXOpeningElement[name.name=/^[a-z]/] > JSXAttribute[name.name='role'][value.value=/^(alert)?dialog$/]",
    message: DIALOG_ROLE_MESSAGE,
  },
  {
    selector:
      "JSXOpeningElement[name.name=/^[a-z]/] > JSXAttribute[name.name='role'][value.expression.value=/^(alert)?dialog$/]",
    message: DIALOG_ROLE_MESSAGE,
  },
  {
    selector: "JSXOpeningElement[name.name=/^[a-z]/] > JSXAttribute[name.name='aria-modal']",
    message: DIALOG_ROLE_MESSAGE,
  },
];
/**
 * Ark dialog and drawer parts (`AppDialog.Content`, `.Positioner`, `.Backdrop`, `AppDrawer.*`)
 * stack in AppDialog.css alone, so their props are a whitelist rather than a list of bad
 * spellings: a part takes only the attributes named in DIALOG_PART_ATTRIBUTES, its class is one
 * string literal listed in components/dialogParts.mjs (Stylelint lets no sheet but AppDialog.css
 * set a z-index on those classes), and it takes no spread (`{...{ className }}`) and no `asChild`
 * (Ark would merge the part's props into a child whose class nothing checks). AppDialog and
 * AppDrawer are used only as JSX member names under their own import names: an alias
 * (`const Content = AppDialog.Content`), a destructure, a computed member, a renamed import
 * (`import { AppDialog as D }`), or the module taken whole (a namespace import, `export *` or a
 * dynamic `import()`, then `<M.AppDialog.Content>`) would carry a part past the JSX checks; type
 * queries (`typeof AppDialog`) carry nothing at runtime and stay allowed. No inline style writes
 * the stack's custom properties.
 */
const DIALOG_PART = `JSXOpeningElement[name.object.name=/^App(Dialog|Drawer)$/][name.property.name=/^(Content|Positioner|Backdrop)$/]`;
const DIALOG_PART_ATTRIBUTES = '^(className|placement|motion|tone|style|aria-label|data-[a-z-]+)$';
const DIALOG_PART_MESSAGE =
  'An AppDialog / AppDrawer part (Content, Positioner, Backdrop) takes one string-literal class listed in components/dialogParts.mjs and only the attributes in DIALOG_PART_ATTRIBUTES (no spread, no asChild), so Stylelint keeps its z-index in AppDialog.css; register the class there.';
const DIALOG_PART_SELECTORS = [
  {
    selector: `${DIALOG_PART} > JSXAttribute[name.name='className']:not([value.type='Literal'][value.value=/^(${DIALOG_PART_CLASSES.join('|')})$/])`,
    message: DIALOG_PART_MESSAGE,
  },
  {
    selector: `${DIALOG_PART} > JSXAttribute:not([name.name=/${DIALOG_PART_ATTRIBUTES}/])`,
    message: DIALOG_PART_MESSAGE,
  },
  { selector: `${DIALOG_PART} > JSXSpreadAttribute`, message: DIALOG_PART_MESSAGE },
  {
    selector:
      'Identifier[name=/^App(Dialog|Drawer)$/]:not(ImportSpecifier > Identifier, VariableDeclarator > Identifier.id, TSTypeQuery Identifier)',
    message:
      'Use AppDialog / AppDrawer only as a JSX member name (<AppDialog.Content>): an alias, a destructure or a computed member carries a part past the dialog part checks.',
  },
  ...['AppDialog', 'AppDrawer'].map((name) => ({
    selector: `ImportSpecifier[imported.name='${name}'][local.name!='${name}']`,
    message: `Import ${name} under its own name: a renamed part (<D.Content>) is not held to the dialog part checks.`,
  })),
  {
    selector: [
      'ImportDeclaration[source.value=/(^|\\/)AppDialog$/] > ImportNamespaceSpecifier',
      'ExportAllDeclaration[source.value=/(^|\\/)AppDialog$/]',
      'ImportExpression[source.value=/(^|\\/)AppDialog$/]',
    ].join(', '),
    message:
      'Import AppDialog / AppDrawer by name, not the AppDialog module as a namespace, a re-export (export *) or a dynamic import: <M.AppDialog.Content> is not held to the dialog part checks.',
  },
  {
    selector:
      "JSXAttribute[name.name='style'] Property[key.value=/^--(layer-overlay|layer-index|z-index)$/]",
    message:
      'Only AppDialog.css and zag set --layer-overlay, --layer-index and --z-index: overlays stack there alone.',
  },
];
/**
 * Landmarks are few, so they stay useful: a named `<section>` is a `region` landmark, which is a
 * last resort when no other landmark fits. A section takes its structure from the heading that
 * opens it; content with no heading that still needs a name is a named `role="group"`. A focusable
 * scroll container is the exception: it needs a name, and `region` is the role that carries one.
 */
const LANDMARK_MESSAGE =
  'Do not name a <section> or give an element role="region" (a region landmark is a last resort): let the heading inside give the structure, or name a role="group" when there is no heading.';
const LANDMARK_SELECTORS = [
  {
    selector:
      "JSXOpeningElement[name.name='section'] > JSXAttribute[name.name=/^(aria-label(ledby)?|title)$/]",
    message: LANDMARK_MESSAGE,
  },
  {
    selector:
      "JSXOpeningElement[name.name=/^[a-z]/] > JSXAttribute[name.name='role'][value.value='region']",
    message: LANDMARK_MESSAGE,
  },
  {
    selector:
      "JSXOpeningElement[name.name=/^[a-z]/] > JSXAttribute[name.name='role'] > JSXExpressionContainer > Literal[value='region']",
    message: LANDMARK_MESSAGE,
  },
];
/**
 * A group heading takes its level from where it is placed (docs/DESIGN.md, Structure for screen
 * readers): `SectionHeading` or `PlacedHeading` from `components/SectionHeading.tsx`, never a
 * literal `<h2>`–`<h6>`, whose level breaks when its surface moves under another title. A page's
 * own `<h1>` title stays literal.
 */
const LITERAL_HEADING_SELECTORS = [
  {
    selector: 'JSXOpeningElement[name.name=/^h[2-6]$/]',
    message:
      'Write a group heading as SectionHeading or PlacedHeading (components/SectionHeading.tsx): its level comes from where it is placed, never a literal <h2>–<h6>.',
  },
];
/** Folds (docs/DESIGN.md Components, Folding): every one is the shared `Disclosure`, the only file that renders the native pair. */
const DISCLOSURE_FILE = 'packages/web/src/components/Disclosure.tsx';
const FOLD_MESSAGE =
  'Fold content with the shared Disclosure (components/Disclosure.tsx, docs/DESIGN.md Folding); it owns the native details/summary.';
const FORBIDDEN_FOLD_ELEMENTS = [
  { element: 'details', message: FOLD_MESSAGE },
  { element: 'summary', message: FOLD_MESSAGE },
];
/**
 * A hand-written expand state (`aria-expanded` on a key) is a fold the shared Disclosure owns.
 * The keys that keep one, and why the native pair does not fit each (docs/DESIGN.md Folding):
 * a popup trigger opens a sheet or dialog rather than folding content; a structural exception is
 * a fold whose head row carries other controls (a summary holds no interactive content) or whose
 * content sits outside the element that would have to be the details. An entry names the one
 * shared key in its file allowed to carry the state; every other key and element there stays
 * under the rule (ESLint options apply per file; this is the narrowest grain the rule offers).
 */
const EXPAND_STATE_OWNERS = {
  'packages/web/src/features/room/components/RoomShell.tsx': {
    key: 'IconButton',
    reason: 'popup trigger: the room menu sheet',
  },
  'packages/web/src/features/room/components/RoomStageHud.tsx': {
    key: 'Pressable',
    reason: 'popup trigger: the stage chips open their detail dialogs',
  },
  'packages/web/src/routes/admin/components/CountryFilter.tsx': {
    key: 'Button',
    reason: 'popup trigger: the country sheet',
  },
  'packages/web/src/components/Select.tsx': {
    key: 'Pressable',
    reason: 'popup trigger: the pick sheet',
  },
  'packages/web/src/routes/admin/components/Primitives.tsx': {
    key: 'Pressable',
    reason: 'popup trigger: the page switcher sheet',
  },
  'packages/web/src/routes/admin/words/wordLabels.tsx': {
    key: 'Button',
    reason: 'popup trigger: the choice filter sheet',
  },
  'packages/web/src/features/room/components/RoomGameSummary.tsx': {
    key: 'Pressable',
    reason:
      'structural: the title row carries tool keys beside the fold head, and the room owns the open state',
  },
  'packages/web/src/routes/admin/pages/RoomsPage.tsx': {
    key: 'Button',
    reason: 'structural: a table row expands into the next row; details cannot span table rows',
  },
  'packages/web/src/games/decrypto/room/DecryptoTeamSetup.tsx': {
    key: 'Pressable',
    reason:
      'structural: the truncated name sits in a row with the move key, the full name below the row',
  },
};
const EXPAND_STATE_MESSAGE =
  'Fold content with the shared Disclosure (docs/DESIGN.md Folding); a popup trigger or a structural exception is registered in EXPAND_STATE_OWNERS with its reason.';
const FORBIDDEN_EXPAND_STATE = [{ propName: 'aria-expanded', message: EXPAND_STATE_MESSAGE }];
const FIELD_COMPONENT_FILES = [
  'packages/web/src/components/{TextField,TextArea,Checkbox,Radio,Switch,Range}.tsx',
];
/**
 * Shared components that wrap one native element and forward its attributes (the field
 * components, Button, IconButton, Pressable): passing the rest props on is their contract, so
 * `jsx-props-no-spreading` holds for everything else and not for them.
 */
const NATIVE_ELEMENT_WRAPPER_FILES = [
  ...FIELD_COMPONENT_FILES,
  'packages/web/src/components/{Button,IconButton,Pressable}.tsx',
];

/**
 * Keys (docs/DESIGN.md「按键」): pages draw a press with the shared Button family — `Button`,
 * `ButtonLink`, `IconButton`, `Pressable` (a press around the page's own face), `Chip`, `OptionRow`,
 * `ChoiceCard`; a pointer shortcut to another text field is `FieldShortcut` (a label, not a key).
 * A native `<button>` or a `role="button"` element restarts its own skin, so outside the files
 * registered here, each with the reason no shared key draws it, both are errors.
 */
const BUTTON_PRIMITIVES = {
  'packages/web/src/components/Button.tsx':
    'the shared key itself: variants, sizes, density and the press feedback live here',
  'packages/web/src/components/IconButton.tsx':
    'the shared icon-only key itself: glyph, variants and the touch target live here',
  'packages/web/src/components/Pressable.tsx':
    'the shared bare press: button semantics, focus ring and press feedback around a page face',
  'packages/web/src/components/Chip.tsx':
    'the shared chip itself: filter, selection (aria-pressed) and small action pills',
  'packages/web/src/components/ChoiceCard.tsx':
    'the shared choice card itself: the illustrated vote / quest card with its picked state',
  'packages/web/src/components/OptionRow.tsx':
    'the shared option row itself: a pick-list, listbox option or navigation row with picture, icon, count and check',
  'packages/web/src/components/Badge.tsx':
    'pressable badge: the badge skin is the key (status pill that opens its detail)',
  'packages/web/src/components/GameSettings.tsx':
    'settings radio group: role=radio options with roving focus over the group',
  'packages/web/src/components/NumPad.tsx':
    'room-code keypad: a fixed 3×4 grid of digit keys drawn as one keypad',
  'packages/web/src/components/TextField.tsx':
    'password reveal toggle: inset inside the field, drawn by the field it belongs to',
  'packages/web/src/features/drawing/components/DrawingToolbar.tsx':
    'canvas tool palette: tool, swatch and panel keys sized and inked from the drawing palette',
  'packages/web/src/features/room/components/RoomSeatTile.tsx':
    'seat board tile: avatar, frame and seat states are the tile itself',
  'packages/web/src/features/room/components/RoomPlayerPickList.tsx':
    'player pick row: role radio / checkbox with roving focus over the seat list',
  'packages/web/src/features/room/components/RoomTracks.tsx':
    'track cell: each cell is a state on the game track grid',
  'packages/web/src/games/spotmatch/room/SpotmatchPlayBoard.tsx':
    'card symbol: absolutely placed, rotated and scaled per symbol on the round card',
  'packages/web/src/features/assistant/components/AssistantBubbleFab.tsx':
    'floating bubble: placed anywhere inside the safe area by its own pointer drag',
  'packages/web/src/games/werewolf/screens/ConfigScreen/components/RoleChip.tsx':
    'config role chip: kept as is by the #491 ruling (tap to pick, long press for the intro)',
  'packages/web/src/features/gacha/pack/PackReveal.tsx':
    'card pack tear handle: a transparent press over the drawn seal, dragged to tear or tapped',
};
const BUTTON_KEY_MESSAGE =
  'Keys are the shared Button, ButtonLink, IconButton, Pressable, Chip, OptionRow or ChoiceCard (docs/DESIGN.md#按键); a native one belongs in BUTTON_PRIMITIVES with its reason.';
const FORBIDDEN_BUTTON_ELEMENT = { element: 'button', message: BUTTON_KEY_MESSAGE };
const ROLE_BUTTON_SELECTOR = {
  selector: "JSXAttribute[name.name='role'][value.value='button']",
  message: BUTTON_KEY_MESSAGE,
};

/** The shared assistant (bubble, window, messages, its services): game-agnostic, no room UI. */
const ASSISTANT_MODULE_DIRS = [
  'packages/web/src/features/assistant/',
  'packages/web/src/services/assistant/',
];
const isAssistantModule = (file) => ASSISTANT_MODULE_DIRS.some((dir) => file.startsWith(dir));

const SCENE_IMAGE_MESSAGE =
  'scene 不加载网络图片：画进 canvas/WebGL 的跨域图片会污染画布（Sentry 7B），加载失败会打掉整个房间页。确需加载先回方案。';

/** Ways a network image reaches the scene's WebGL canvas. */
const SCENE_IMAGE_SELECTORS = [
  { selector: "NewExpression[callee.name='Image']", message: SCENE_IMAGE_MESSAGE },
  { selector: "CallExpression[callee.name='createCorsImage']", message: SCENE_IMAGE_MESSAGE },
  {
    selector: "CallExpression[callee.object.name='Assets'][callee.property.name='load']",
    message: SCENE_IMAGE_MESSAGE,
  },
];

/**
 * `@typescript-eslint/no-unused-vars` options. `caughtErrors: 'all'` (the default, spelled out)
 * reports a catch binding that is never read, and no ignore pattern applies to catch bindings. A
 * catch without a binding that does not throw (`catch {}`) is outside both this rule and
 * `preserve-caught-error`.
 */
const UNUSED_VARS_OPTIONS = {
  argsIgnorePattern: '^_',
  varsIgnorePattern: '^_',
  caughtErrors: 'all',
};

/**
 * The viewport is read in one module, `theme/windowClass.ts` (docs/DESIGN.md「Window classes」):
 * everything else asks it through `useViewportWidth`, `readWindowSize` or `getVisualViewport`, so
 * every viewport-dependent decision has one source to search and one measure.
 */
const VIEWPORT_MODULE = 'packages/web/src/theme/windowClass.ts';
/** The test environment's jsdom stubs: it builds the visual viewport jsdom lacks from the window. */
const TEST_ENVIRONMENT_SETUP = 'packages/web/src/test/setup.ts';
const VIEWPORT_READ_MESSAGE =
  'Read the viewport through theme/windowClass.ts (useViewportWidth, readWindowSize, getVisualViewport).';
const MATCH_MEDIA_LITERAL_MESSAGE =
  'Pass matchMedia a string literal (preference queries only); size queries live in theme/windowClass.ts.';
const VIEWPORT_GLOBALS = [
  'innerWidth',
  'innerHeight',
  'outerWidth',
  'outerHeight',
  'visualViewport',
  'screen',
];
const VIEWPORT_READ = {
  globals: VIEWPORT_GLOBALS.map((name) => ({ name, message: VIEWPORT_READ_MESSAGE })),
  properties: ['window', 'globalThis', 'self'].flatMap((object) =>
    VIEWPORT_GLOBALS.map((property) => ({ object, property, message: VIEWPORT_READ_MESSAGE })),
  ),
  selectors: [
    {
      selector:
        "MemberExpression[object.property.name='documentElement'][property.name=/^client(Width|Height)$/]",
      message: VIEWPORT_READ_MESSAGE,
    },
    {
      // A size media query in script; preference queries (reduced motion, display mode) stay.
      selector:
        'CallExpression[callee.name="matchMedia"] > :first-child:matches(Literal[value=/width|height|aspect-ratio|orientation/], TemplateLiteral)',
      message: VIEWPORT_READ_MESSAGE,
    },
    {
      selector:
        'CallExpression[callee.property.name="matchMedia"] > :first-child:matches(Literal[value=/width|height|aspect-ratio|orientation/], TemplateLiteral)',
      message: VIEWPORT_READ_MESSAGE,
    },
    {
      // A query in a variable would hide a size query from the two checks above.
      selector: 'CallExpression[callee.name="matchMedia"] > :first-child:not(Literal)',
      message: MATCH_MEDIA_LITERAL_MESSAGE,
    },
    {
      selector: 'CallExpression[callee.property.name="matchMedia"] > :first-child:not(Literal)',
      message: MATCH_MEDIA_LITERAL_MESSAGE,
    },
  ],
};

/** The web client's production syntax checks (the viewport selectors are added per file group). */
const WEB_SYNTAX_SELECTORS = [
  ...RENAMED_IDENTIFIER_SELECTORS,
  ...UI_STYLE_SELECTORS,
  ...AVATAR_RATIO_SELECTORS,
  ...AVATAR_DRAWING_SELECTORS,
  ...PANEL_TAB_BAR_SELECTORS,
  ...KEY_PRESS_SELECTORS,
  ...DIALOG_ROLE_SELECTORS,
  ...DIALOG_PART_SELECTORS,
  ...LANDMARK_SELECTORS,
  ...LITERAL_HEADING_SELECTORS,
  ...IMAGE_LOAD_SELECTORS,
  ROLE_BUTTON_SELECTOR,
];

const WEB_PRODUCTION = {
  files: ['packages/web/{src,preview}/**/*.{ts,tsx}'],
  ignores: ['**/__tests__/**', '**/*.test.{ts,tsx}'],
};

const RANDOM_PROPERTY = {
  object: 'Math',
  property: 'random',
  message: 'Inject an engine RNG or use platform/identifiers for IDs.',
};

const IMAGE_PROPERTIES = ['window', 'globalThis', 'self'].map((object) => ({
  object,
  property: 'Image',
  message: IMAGE_LOAD_MESSAGE,
}));

/** Whether a file is a registered button primitive (a BUTTON_PRIMITIVES glob matches it). */
function isButtonPrimitive(file) {
  return Object.keys(BUTTON_PRIMITIVES).some((pattern) => path.matchesGlob(file, pattern));
}

const ADMIN_KEY_MESSAGE =
  'Admin keys and links are the shared Button, ButtonLink, IconButton, Pressable or OptionRow (docs/DESIGN.md density); they own the look.';

export default tseslint.config(
  // =========================================================================
  // Global ignores (replaces ignorePatterns)
  // =========================================================================
  {
    ignores: [
      'node_modules/',
      '.venv/',
      '**/dist/',
      '**/.wrangler/',
      'build/',
      'playwright-report/',
      'test-results/',
      '**/*.config.js',
      '**/*.config.mjs',
      'miniapp/',
      'scripts/**/*.ts',
      'functions/',
      '**/worker-configuration.d.ts',
    ],
  },

  // =========================================================================
  // Base configs
  // =========================================================================
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  reactPlugin.configs.flat.recommended,
  reactPlugin.configs.flat['jsx-runtime'],
  reactHooks.configs.flat.recommended,

  // Global React settings (must be top-level so react plugin picks it up)
  { settings: { react: { version: 'detect' } } },

  // =========================================================================
  // Main config for all TS/TSX files
  // =========================================================================
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      'simple-import-sort': simpleImportSort,
    },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
        ecmaFeatures: { jsx: true },
      },
    },
    settings: {
      react: { version: 'detect' },
    },
    rules: {
      // TypeScript — base
      '@typescript-eslint/no-explicit-any': 'error',
      // An error, not a warning, so CI fails on it and not only the commit hook: an unread catch
      // binding is a caught value dropped without a log, a rethrow or a hand-off.
      '@typescript-eslint/no-unused-vars': ['error', UNUSED_VARS_OPTIONS],
      // A catch that throws a new error passes the caught value as its `cause`, so logs and Sentry
      // keep the original failure. ESLint 10 enables this rule in `eslint:recommended`; the option
      // also covers a `catch {}` without a binding that throws.
      'preserve-caught-error': ['error', { requireCatchParameter: true }],
      '@typescript-eslint/no-require-imports': 'warn',
      '@typescript-eslint/no-empty-object-type': 'off',

      // TypeScript — type-checked: keep high-value async/promise rules
      // no-floating-promises, no-misused-promises, await-thenable enabled by recommendedTypeChecked
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-unnecessary-type-assertion': 'warn',

      // Enforce `import type` for type-only imports (required by verbatimModuleSyntax)
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports', disallowTypeAnnotations: false },
      ],

      // TypeScript — type-checked: no-unsafe-* family
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-unsafe-enum-comparison': 'error',
      '@typescript-eslint/restrict-template-expressions': 'off',

      // Detect unused private class members
      'no-unused-private-class-members': 'warn',

      // React
      'react/prop-types': 'off',

      // React Compiler rules (eslint-plugin-react-hooks flat recommended) stay on: the web client
      // compiles every component, so a violation is a miscompile risk, not a style nit.

      // Console — use the package logger (packages/web/src/utils/logger.ts) instead
      'no-console': 'error',

      // Deprecated identifiers — prevent regression after bulk renames
      'no-restricted-syntax': ['error', ...RENAMED_IDENTIFIER_SELECTORS],

      // Import sorting
      'simple-import-sort/imports': 'warn',
      'simple-import-sort/exports': 'warn',

      // Naming conventions
      '@typescript-eslint/naming-convention': [
        'warn',
        // Default: camelCase, no leading underscore
        { selector: 'default', format: ['camelCase'] },
        // Variables: allow _prefix for exhaustive checks / destructuring placeholders
        {
          selector: 'variable',
          format: ['camelCase', 'UPPER_CASE', 'PascalCase'],
          leadingUnderscore: 'allow',
        },
        // Functions: camelCase | PascalCase (React components)
        { selector: 'function', format: ['camelCase', 'PascalCase'] },
        // Parameters: allow _prefix for unused callback params
        { selector: 'parameter', format: ['camelCase'], leadingUnderscore: 'allow' },
        // Class / interface / type alias / enum: PascalCase
        { selector: 'typeLike', format: ['PascalCase'] },
        // Enum members: PascalCase | UPPER_CASE
        { selector: 'enumMember', format: ['PascalCase', 'UPPER_CASE'] },
        // Object literal properties & methods: relax (external APIs, JSON keys, mock components)
        { selector: 'objectLiteralProperty', format: null },
        { selector: 'objectLiteralMethod', format: null },
        { selector: 'typeProperty', format: null },
        // Import: allow any (third-party naming out of our control)
        { selector: 'import', format: null },
      ],
    },
  },

  // =========================================================================
  // Test file overrides
  // =========================================================================
  {
    files: ['**/__tests__/**', '**/*.test.ts', '**/*.test.tsx'],
    plugins: {
      'testing-library': testingLibrary,
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      // vi.fn() results trigger false positives for unbound-method
      '@typescript-eslint/unbound-method': 'off',

      // testing-library best practices
      'testing-library/await-async-queries': 'error',
      'testing-library/no-await-sync-queries': 'error',
      'testing-library/no-debugging-utils': 'warn',
      'testing-library/no-unnecessary-act': 'warn',
      'testing-library/prefer-screen-queries': 'off',
    },
  },

  // =========================================================================
  // E2E (Playwright) — not React components, disable hooks rules
  // =========================================================================
  {
    files: ['e2e/**/*.ts'],
    rules: {
      'react-hooks/rules-of-hooks': 'off',
      'no-restricted-syntax': [
        'error',
        ...RENAMED_IDENTIFIER_SELECTORS,
        ...E2E_LOCATOR_SELECTORS,
        ...E2E_WAIT_SELECTORS,
      ],
    },
  },
  // Specs take test and expect from the app fixture, whose auto fixtures attach the command-frame
  // report and the event record; a spec importing them from Playwright would run without them.
  {
    files: ['e2e/specs/**/*.ts', 'e2e/visual/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@playwright/test',
              importNames: ['test', 'expect'],
              allowTypeImports: true,
              message: "Import test and expect from '../fixtures/app.fixture'.",
            },
          ],
        },
      ],
    },
  },
  // The budgets themselves: the only place an e2e wait number is written.
  {
    files: ['e2e/helpers/budgets.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...RENAMED_IDENTIFIER_SELECTORS,
        ...E2E_LOCATOR_SELECTORS,
        ...E2E_SWALLOW_SELECTORS,
        ...E2E_PAGE_FACTORY_SELECTORS,
      ],
    },
  },
  // The fixture factories open the contexts and pages.
  {
    files: ['e2e/fixtures/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...RENAMED_IDENTIFIER_SELECTORS,
        ...E2E_LOCATOR_SELECTORS,
        ...E2E_BUDGET_SELECTORS,
        ...E2E_SWALLOW_SELECTORS,
      ],
    },
  },
  // Screenshot room data: its time fields (nowMs, remaining durations) are snapshot content, not waits.
  {
    files: ['e2e/visual/room-fixtures.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...RENAMED_IDENTIFIER_SELECTORS,
        ...E2E_LOCATOR_SELECTORS,
        ...E2E_SWALLOW_SELECTORS,
        ...E2E_PAGE_FACTORY_SELECTORS,
      ],
    },
  },

  // =========================================================================
  // E2E diagnostics helper — forwards browser console for debugging
  // =========================================================================
  {
    files: ['e2e/helpers/diagnostics.ts'],
    rules: {
      'no-console': 'off',
      // Forwarding an API error's body is best effort: a body that is not JSON is the norm.
      'no-restricted-syntax': [
        'error',
        ...RENAMED_IDENTIFIER_SELECTORS,
        ...E2E_LOCATOR_SELECTORS,
        ...E2E_BUDGET_SELECTORS,
        ...E2E_PAGE_FACTORY_SELECTORS,
      ],
    },
  },

  // =========================================================================
  // JS files — disable type-checked rules (no tsconfig coverage)
  // =========================================================================
  {
    files: ['**/*.{js,mjs,mts,cjs}'],
    ...tseslint.configs.disableTypeChecked,
  },

  // Repository scripts run on Node: its globals are defined, anything else is an undefined name.
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
    rules: {
      'no-undef': 'error',
      '@typescript-eslint/no-unused-vars': ['error', UNUSED_VARS_OPTIONS],
    },
  },

  // Standalone browser prototypes are not covered by the TypeScript web config.
  {
    files: ['mockups/**/*.js'],
    languageOptions: {
      globals: globals.browser,
    },
  },

  // =========================================================================
  // Cloudflare Workers (api-worker) — Workers runtime, no React
  // =========================================================================
  {
    files: ['packages/api-worker/**/*.ts'],
    rules: {
      // Workers must use structured logger — only lib/logger.ts may call console directly
      'no-console': 'error',
      // Disable React rules — no UI framework in Workers
      'react/no-unknown-property': 'off',
      '@typescript-eslint/naming-convention': 'off',
    },
  },
  // api-worker tests: use tsconfig.test.json so `cloudflare:test` types resolve.
  // projectService doesn't discover non-standard tsconfig filenames;
  // explicit `project` is required per typescript-eslint docs.
  {
    files: ['packages/api-worker/src/**/__tests__/**/*.ts', 'packages/api-worker/test/**/*.ts'],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: './packages/api-worker/tsconfig.test.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  // Allow console.* only in the Worker logger abstraction
  {
    files: ['packages/api-worker/src/platform/observability/logger.ts'],
    rules: {
      'no-console': 'off',
    },
  },

  // =========================================================================
  // Web client (packages/web) — React DOM
  // =========================================================================
  {
    files: ['packages/web/**/*.{ts,tsx}'],
    rules: {
      // Untrusted strings render only through React's default escaping (docs/web-client-rewrite.md §5.11).
      'react/no-danger': 'error',
    },
  },
  // UI drift lock: design values live in stylesheets (Stylelint), components own their elements.
  {
    ...WEB_PRODUCTION,
    rules: {
      'no-restricted-syntax': ['error', ...WEB_SYNTAX_SELECTORS, ...VIEWPORT_READ.selectors],
      '@typescript-eslint/no-restricted-types': [
        'error',
        {
          types: {
            CSSProperties: INLINE_STYLE_MESSAGE,
            'React.CSSProperties': INLINE_STYLE_MESSAGE,
          },
        },
      ],
      'react/jsx-props-no-spreading': [
        'error',
        { html: 'enforce', custom: 'ignore', explicitSpread: 'ignore' },
      ],
      'no-restricted-imports': restrictedImports(),
      'react/forbid-elements': [
        'error',
        {
          forbid: [
            ...FORBIDDEN_FIELD_ELEMENTS,
            FORBIDDEN_DIALOG_ELEMENT,
            ...FORBIDDEN_FOLD_ELEMENTS,
            FORBIDDEN_BUTTON_ELEMENT,
            FORBIDDEN_IMG_ELEMENT,
          ],
        },
      ],
    },
  },
  // The viewport module reads the viewport; every other check holds there.
  {
    files: [VIEWPORT_MODULE],
    rules: { 'no-restricted-syntax': ['error', ...WEB_SYNTAX_SELECTORS] },
  },
  // Script images are CORS loads made by createCorsImage alone (IMAGE_LOAD_SELECTORS).
  {
    files: WEB_PRODUCTION.files,
    ignores: [...WEB_PRODUCTION.ignores, CORS_IMAGE_MODULE],
    rules: {
      'no-restricted-globals': ['error', { name: 'Image', message: IMAGE_LOAD_MESSAGE }],
      'no-restricted-properties': ['error', ...IMAGE_PROPERTIES],
    },
  },
  {
    files: [CORS_IMAGE_MODULE],
    rules: {
      'no-restricted-globals': ['error', ...VIEWPORT_READ.globals],
      'no-restricted-properties': ['error', ...VIEWPORT_READ.properties, RANDOM_PROPERTY],
    },
  },
  // The viewport is read in theme/windowClass.ts alone (VIEWPORT_READ).
  {
    files: WEB_PRODUCTION.files,
    ignores: [
      ...WEB_PRODUCTION.ignores,
      VIEWPORT_MODULE,
      CORS_IMAGE_MODULE,
      TEST_ENVIRONMENT_SETUP,
    ],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'Image', message: IMAGE_LOAD_MESSAGE },
        ...VIEWPORT_READ.globals,
      ],
      'no-restricted-properties': ['error', ...IMAGE_PROPERTIES, ...VIEWPORT_READ.properties],
    },
  },
  {
    files: ['packages/{api-worker,game-engine}/src/**/*.{ts,tsx}'],
    ignores: [...WEB_PRODUCTION.ignores, '**/*.stories.tsx'],
    rules: { 'no-restricted-properties': ['error', RANDOM_PROPERTY] },
  },
  {
    files: [VIEWPORT_MODULE, TEST_ENVIRONMENT_SETUP],
    rules: { 'no-restricted-properties': ['error', ...IMAGE_PROPERTIES, RANDOM_PROPERTY] },
  },
  {
    files: ['packages/web/src/**/*.{ts,tsx}'],
    ignores: [
      ...WEB_PRODUCTION.ignores,
      '**/*.stories.tsx',
      '**/features/gacha/pack/**',
      VIEWPORT_MODULE,
      CORS_IMAGE_MODULE,
      TEST_ENVIRONMENT_SETUP,
    ],
    rules: {
      'no-restricted-properties': [
        'error',
        ...IMAGE_PROPERTIES,
        ...VIEWPORT_READ.properties,
        RANDOM_PROPERTY,
      ],
    },
  },
  // Folds are the shared Disclosure: no key keeps its own expand state outside the registry.
  {
    files: WEB_PRODUCTION.files,
    ignores: WEB_PRODUCTION.ignores,
    rules: {
      'react/forbid-dom-props': ['error', { forbid: FORBIDDEN_EXPAND_STATE }],
      'react/forbid-component-props': ['error', { forbid: FORBIDDEN_EXPAND_STATE }],
    },
  },
  // A registered file: only its named key may carry the state.
  ...Object.entries(EXPAND_STATE_OWNERS).map(([file, { key }]) => ({
    files: [file],
    rules: {
      'react/forbid-component-props': [
        'error',
        { forbid: FORBIDDEN_EXPAND_STATE.map((entry) => ({ ...entry, allowedFor: [key] })) },
      ],
    },
  })),
  // The scene stage draws into a WebGL canvas: a cross-origin image drawn there taints it and the
  // next upload throws (Sentry 7B), and a failed load has no place to land but the room's error
  // page. So the scene loads no images. svgTexture.ts is exempt: its Image only decodes the SVG
  // markup the code itself builds (a data: URL), never a network resource.
  {
    files: ['packages/web/src/scene/**/*.{ts,tsx}'],
    ignores: [...WEB_PRODUCTION.ignores, 'packages/web/src/scene/svgTexture.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...RENAMED_IDENTIFIER_SELECTORS,
        ...UI_STYLE_SELECTORS,
        ...AVATAR_RATIO_SELECTORS,
        ...AVATAR_DRAWING_SELECTORS,
        ...PANEL_TAB_BAR_SELECTORS,
        ...KEY_PRESS_SELECTORS,
        ...DIALOG_ROLE_SELECTORS,
        ...DIALOG_PART_SELECTORS,
        ...LANDMARK_SELECTORS,
        ...LITERAL_HEADING_SELECTORS,
        ...IMAGE_LOAD_SELECTORS,
        ROLE_BUTTON_SELECTOR,
        ...SCENE_IMAGE_SELECTORS,
        ...VIEWPORT_READ.selectors,
      ],
    },
  },
  // Registered button primitives draw their own native key (reasons in BUTTON_PRIMITIVES).
  {
    files: Object.keys(BUTTON_PRIMITIVES),
    ignores: WEB_PRODUCTION.ignores,
    rules: {
      'react/forbid-elements': [
        'error',
        {
          forbid: [
            ...FORBIDDEN_FIELD_ELEMENTS,
            FORBIDDEN_DIALOG_ELEMENT,
            ...FORBIDDEN_FOLD_ELEMENTS,
            FORBIDDEN_IMG_ELEMENT,
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        ...RENAMED_IDENTIFIER_SELECTORS,
        ...UI_STYLE_SELECTORS,
        ...AVATAR_RATIO_SELECTORS,
        ...AVATAR_DRAWING_SELECTORS,
        ...PANEL_TAB_BAR_SELECTORS,
        ...KEY_PRESS_SELECTORS,
        ...DIALOG_ROLE_SELECTORS,
        ...DIALOG_PART_SELECTORS,
        ...LANDMARK_SELECTORS,
        ...LITERAL_HEADING_SELECTORS,
        ...IMAGE_LOAD_SELECTORS,
        ...VIEWPORT_READ.selectors,
      ],
    },
  },
  // The field components are the native field elements' owners: they alone render them. The
  // shared Stepper owns its editable count the same way (its look is Stepper.css, locked).
  {
    files: [...FIELD_COMPONENT_FILES, 'packages/web/src/components/Stepper.tsx'],
    rules: {
      'react/forbid-elements': [
        'error',
        { forbid: [FORBIDDEN_DIALOG_ELEMENT, ...FORBIDDEN_FOLD_ELEMENTS, FORBIDDEN_IMG_ELEMENT] },
      ],
    },
  },
  // Registered image owners draw their own <img> (what each draws in IMAGE_OWNERS); a button
  // primitive among them keeps its native key.
  {
    files: Object.keys(IMAGE_OWNERS).filter((file) => !isButtonPrimitive(file)),
    ignores: WEB_PRODUCTION.ignores,
    rules: {
      'react/forbid-elements': [
        'error',
        {
          forbid: [
            ...FORBIDDEN_FIELD_ELEMENTS,
            FORBIDDEN_DIALOG_ELEMENT,
            ...FORBIDDEN_FOLD_ELEMENTS,
            FORBIDDEN_BUTTON_ELEMENT,
          ],
        },
      ],
    },
  },
  {
    files: Object.keys(IMAGE_OWNERS).filter(isButtonPrimitive),
    ignores: WEB_PRODUCTION.ignores,
    rules: {
      'react/forbid-elements': [
        'error',
        {
          forbid: [
            ...FORBIDDEN_FIELD_ELEMENTS,
            FORBIDDEN_DIALOG_ELEMENT,
            ...FORBIDDEN_FOLD_ELEMENTS,
          ],
        },
      ],
    },
  },
  // The shared fold renders the native details/summary pair; nothing else does.
  {
    files: [DISCLOSURE_FILE],
    rules: {
      'react/forbid-elements': [
        'error',
        {
          forbid: [
            ...FORBIDDEN_FIELD_ELEMENTS,
            FORBIDDEN_DIALOG_ELEMENT,
            FORBIDDEN_BUTTON_ELEMENT,
            FORBIDDEN_IMG_ELEMENT,
          ],
        },
      ],
    },
  },
  {
    files: NATIVE_ELEMENT_WRAPPER_FILES,
    rules: { 'react/jsx-props-no-spreading': 'off' },
  },
  // The admin console draws keys with the shared Button family (Button, ButtonLink, IconButton,
  // Pressable, OptionRow) like every other page; a native <button>, <a>, router <Link> or a
  // role="button" element there would restart its own skin.
  {
    files: ['packages/web/src/routes/admin/**/*.tsx'],
    ignores: WEB_PRODUCTION.ignores,
    rules: {
      'react/forbid-elements': [
        'error',
        {
          forbid: [
            ...FORBIDDEN_FIELD_ELEMENTS,
            FORBIDDEN_DIALOG_ELEMENT,
            ...FORBIDDEN_FOLD_ELEMENTS,
            FORBIDDEN_IMG_ELEMENT,
            ...['button', 'a', 'Link', 'NavLink'].map((element) => ({
              element,
              message: ADMIN_KEY_MESSAGE,
            })),
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        ...RENAMED_IDENTIFIER_SELECTORS,
        ...UI_STYLE_SELECTORS,
        ...AVATAR_RATIO_SELECTORS,
        ...AVATAR_DRAWING_SELECTORS,
        ...PANEL_TAB_BAR_SELECTORS,
        ...KEY_PRESS_SELECTORS,
        ...DIALOG_ROLE_SELECTORS,
        ...DIALOG_PART_SELECTORS,
        ...LANDMARK_SELECTORS,
        ...LITERAL_HEADING_SELECTORS,
        ...IMAGE_LOAD_SELECTORS,
        {
          selector: "JSXAttribute[name.name='role'][value.value='button']",
          message: ADMIN_KEY_MESSAGE,
        },
        ...VIEWPORT_READ.selectors,
      ],
    },
  },
  ...[...new Set(Object.values(PACKAGE_ADAPTERS).filter((adapter) => adapter !== null))].map(
    (adapter) => ({
      files: [adapter],
      rules: {
        'no-restricted-imports': restrictedImports({
          adapted: Object.keys(PACKAGE_ADAPTERS).filter(
            (name) => PACKAGE_ADAPTERS[name] === adapter,
          ),
          dialogPrimitive: adapter in DIALOG_PRIMITIVES,
          sheetHost: SHEET_HOSTS.includes(adapter),
          dialogContainer: DIALOG_CONTAINERS.includes(adapter),
        }),
      },
    }),
  ),
  ...Object.keys(DIALOG_PRIMITIVES)
    .filter((file) => !Object.values(PACKAGE_ADAPTERS).includes(file))
    .map((file) => ({
      files: [file],
      rules: {
        'no-restricted-imports': restrictedImports({
          dialogPrimitive: true,
          sheetHost: SHEET_HOSTS.includes(file),
          assistantModule: isAssistantModule(file),
          dialogContainer: DIALOG_CONTAINERS.includes(file),
        }),
      },
    })),
  ...SHEET_HOSTS.filter((file) => !(file in DIALOG_PRIMITIVES)).map((file) => ({
    files: [file],
    rules: {
      'no-restricted-imports': restrictedImports({
        sheetHost: true,
        dialogContainer: DIALOG_CONTAINERS.includes(file),
      }),
    },
  })),
  ...Object.entries(VIEW_TRANSITION_OWNERS).map(([file, apis]) => ({
    files: [file],
    rules: { 'no-restricted-imports': restrictedImports({ viewTransitionApis: apis }) },
  })),
  {
    files: AVATAR_MODULES,
    ignores: WEB_PRODUCTION.ignores,
    rules: { 'no-restricted-imports': restrictedImports({ avatarModule: true }) },
  },
  {
    files: LOOKUP_SLOT_BUILDERS,
    rules: { 'no-restricted-imports': restrictedImports({ lookupSlotBuilder: true }) },
  },
  {
    files: ROOM_ACTION_MODELS,
    ignores: WEB_PRODUCTION.ignores,
    rules: { 'no-restricted-imports': restrictedImports({ roomActionModel: true }) },
  },
  {
    files: ASSISTANT_MODULE_DIRS.map((dir) => `${dir}**/*.{ts,tsx}`),
    ignores: [...WEB_PRODUCTION.ignores, ...Object.keys(DIALOG_PRIMITIVES)],
    rules: { 'no-restricted-imports': restrictedImports({ assistantModule: true }) },
  },
  {
    files: ['packages/web/src/config/avatarShape.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...RENAMED_IDENTIFIER_SELECTORS,
        ...UI_STYLE_SELECTORS,
        ...AVATAR_DRAWING_SELECTORS,
        ...DIALOG_ROLE_SELECTORS,
        ...DIALOG_PART_SELECTORS,
        ...LANDMARK_SELECTORS,
        ...LITERAL_HEADING_SELECTORS,
        ...IMAGE_LOAD_SELECTORS,
        ...VIEWPORT_READ.selectors,
      ],
    },
  },
  {
    files: ['packages/web/src/components/avatar/**'],
    ignores: WEB_PRODUCTION.ignores,
    rules: {
      'no-restricted-syntax': [
        'error',
        ...RENAMED_IDENTIFIER_SELECTORS,
        ...UI_STYLE_SELECTORS,
        ...AVATAR_RATIO_SELECTORS,
        ...DIALOG_ROLE_SELECTORS,
        ...DIALOG_PART_SELECTORS,
        ...LANDMARK_SELECTORS,
        ...LITERAL_HEADING_SELECTORS,
        ...IMAGE_LOAD_SELECTORS,
        ...VIEWPORT_READ.selectors,
      ],
    },
  },
  // The web client's logger is the only place allowed to write to the console.
  {
    files: ['packages/web/src/utils/logger.ts'],
    rules: {
      'no-console': 'off',
    },
  },
);
