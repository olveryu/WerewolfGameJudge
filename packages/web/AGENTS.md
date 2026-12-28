# Web client

Use `modern-web-guidance` for browser-platform work. Start with [design conventions](../../docs/DESIGN.md) and the nearest comparable production screen. `@/` maps to `src/`.

## Visual approval

Browser acceptance, Docker comparisons, baseline updates and CI fixes do not authorize design changes.
Preserve approved fonts, colors, artwork, layout and interactions. Diagnose differences first: for
example, wait for the approved font before measuring text instead of switching to a system font.
If a fix would change an approved decision, show the evidence and proposed change, then wait for
explicit approval. Do not weaken checks or accept an unintended change into the baselines.

Finish implementation, map shared consumers via imports, test IDs, scenes and journeys, then run nonvisual checks. Follow [impact tiers](../../.agents/skills/ui-design/SKILL.md#push-readiness); defer visual checks while edits are planned.
For visual delivery, show the completed Playground captures for one user design confirmation before the authorized commit, preflight and push. Ready PR CI still owns the full matrix. Respect explicit holds.

1. Apply [scene reuse and test admission](../../e2e/AGENTS.md#test-admission) first. Use [UI Playground](../../docs/game-ui-mock-design.md#本地预览与清单) for supported offline layouts, dialogs, interactions and viewer switches; record gaps. Mobile checks do not replace CI comparisons.
   Show 390×844 default text first. Follow the [display and review rules](../../docs/game-ui-mock-design.md#mobile-ui-quality-gate) for ordinary adaptations; do not collect retired stress cases. Review every formal difference.
   Judge the content against the approved design, including open folds, not just component use.
   Compare actual text and guide widths to the parent content box (excluding padding and scrollbars).
   Check for collapsed columns, clipped lines and horizontal overflow in sheets, tabs and subpages.
   Resolve defects and recheck the affected views before comparison.
2. Follow [Visual Preview CI](../../docs/game-ui-mock-design.md#visual-preview-ci) for evidence selection, review and import. Separate intended
   changes from regressions; fix regressions instead of accepting them.
3. The agent accepts only individually verified differences within the confirmed scope. Escalate uncertain or out-of-scope changes. Never regenerate just to make a test pass.

Follow the [screenshot gate](../../e2e/AGENTS.md#screenshot-gate). Report deferred checks as not run. Verification never grants permission to change the design, accept or update baselines, publish or merge.

## Choose the viewport

- Design player screens at **390×844 with default text**. Follow the [representative matrix](../../docs/game-ui-mock-design.md#mobile-ui-quality-gate) for usable reflow and state retention, not additional aesthetic targets. Inspect new design and intended changes, not every automated combination.
- Give query containers space from their parent, not their contents. Follow [query container sizing](../../docs/DESIGN.md#query-container-sizing), especially for centered Flex and Grid children.
- Window classes come only from `theme/windowClass.ts`: width 600 and 840 (Material 3 window classes), compact height 480. Stylelint `media-feature-name-value-allowed-list` rejects any other viewport `width`/`height` media value unless that stylesheet registers it in `stylelint.config.mjs` `WINDOW_MEDIA_THRESHOLDS`; ESLint lets only `theme/windowClass.ts` read the viewport (script uses `useViewportWidth`, `readWindowSize`, `getVisualViewport`). Script thresholds and container query values are not linted: name them beside their reason.
- Use a scrolling column, the shared seat board or `RoomTaskFrame`. Only seats and canvas tasks split, according to their available box (`useRoomArrangement`, stylesheets read `data-arrangement`; [DESIGN.md](../../docs/DESIGN.md) Room arrangement). Games supply slots, not device or orientation checks. Inside a dialog, only `ChoiceDialogBody` sets its choice cards beside their context, in a compact-height window. Do not shrink controls or type to fit a window.
- Admin supports mobile and desktop. Use the admin checks below, not the player width rule.

## Imports and lifecycle

- Routes do not runtime-import services. Services do not import routes or games. Keep `features/room/` game-agnostic and `components/` free of game implementations.
- Compose games only in `games/catalog.ts` and `games/clientModules.tsx`. Register a static `CLIENT_GAME_FACTORIES` import; initialize sessions on demand. Do not branch on game literals in Home, navigation, app or main. Do not add game providers, contexts or facades.
- Create rooms through the shared controller. Compose `RoomCreationService` only in `app/services.ts`. Mount screens behind `RoomEntryBoundary`; use `useReadyRoomSession` for auth, ready state and single-flight `submit`.
- Let `RoomLinkScope` share one link across a room's pages and release it when `roomCode` or user changes. Only `RoomLinkFactory` and the test harness construct `RoomLinkImpl`.
- Use the WebSocket command path, not the Worker HTTP alternative. Preserve unbounded reconnect except terminal codes 1002 and 4000–4003; 4004 retries. Room lifecycle is not player presence.
- Set `durable: true` only for once-per-seat actions the player considers done, with engine-validated scope, required for progress and no deadline fallback. See [realtime §4.6](../../docs/realtime-link-redesign.md).
- Do not persist changeable votes, toggles, moves, host/config commands, real-time actions, page-memory payloads or dialogs that stay open on failure.

## Room interactions

Read the [room shell](../../docs/room-shell-contract.md) and [action zone](../../docs/room-action-zone-design.md) before changing shared behavior.

1. Model actions once as `RoomAction`. Set player audience (`participant` or `anyone`), state (`ready`, `busy`, `blocked`) and explicit groups for multi-action steps. Create host management only for `viewer.isHost`; reference one inventory key for its task.
2. Let `createRoomShellModel` validate ownership. Use `buildRoomActionZone` for current tasks and lookup, `buildRoomMenu` for the rest. Use shared slot builders and `listRoomDirectoryEntries` for placement. Do not duplicate handlers. Declare `confirmation` as data.
3. Hide empty zones. Stages have no zone, player actions or host task; expose only authorized host commands with `stageMenuRole` in the menu.
4. Show one status bar above seats. Pass data (`boardStatus`, `statusNotices`, `statusIcon`, `RoomTrack`), not React content. Only `RoomActionStatus` renders `RoomCompactStatus`.
5. Route taps through `createRoomSeatPressHandler`. Use `useStepInteraction`, shared seat selection and `StepCardPicker` for narrated steps, not custom dialogs or parallel completion state.
6. Apply `applyAudioPlaybackLock` once at the host-management factory exit. Disable non-exempt actions with the shared reason and remove their press handlers. Do not set playback state from UI.
7. Supply `RoomReviewContribution` through `defineClientGameModule`. Build `RoomReviewDocument` from shared blocks. Use `buildRequiredReviewButton` for every viewer in ended phases and werewolf day. Only `useRoomReview` renders, captures and shares.

Before [mockups](../../docs/DESIGN.md#reuse-in-game-mockups) or implementation, compare similar games and map each surface to its shared owner, a proposed extension or a game-only need.
Reuse shared structure and interactions. Extend the owner for matching behaviour (for example, use the illustrated roster in `RoomStageHud`); do not copy JSX or CSS or add game switches.
Keep viewer permissions, rules and game-specific data mapping local. Extract only the common part; a staged reveal need not accept a settled report.
List affected consumers of shared changes for batch verification, including gameplay, rankings, self labels, rewards, review, restart and narrow layout.
For werewolf use the real board harness with `recordAlerts` and one mapped test per preset. Play elections through engine commands and follow [reviewed text](../../AGENTS.md#reviewed-text) for `werewolf-sheriff`.

## Components and CSS

- Follow [Player art direction](../../docs/DESIGN.md#player-art-direction) for every player page, game and role. Use the shared header, rules, configuration and reading marks; check nested and empty states, not just the entry screen.
- Choose the [illustration role](../../docs/DESIGN.md#three-illustration-roles) before adding artwork. Check [screen coverage](../../docs/DESIGN.md#screen-coverage) against actual content and controls, not a sample's inventory or player count.
- Make primary text and control labels sufficient. Add supporting text only for essential rules, state, consequences, errors or accessibility. Render untrusted text through React escaping.
- Use shared keys (`Button`, `ButtonLink`, `IconButton`, `Pressable`, `Chip`, `OptionRow`, `ChoiceCard`), `Disclosure`, shared fields and `Select`. Do not recreate controls with native elements or ARIA roles. Keep page-writing dependencies behind `PACKAGE_ADAPTERS` in `eslint.config.mjs`.
- Use plain CSS, `theme/tokens.css` and `theme/colors.ts`. Choose purpose tokens for corners, layers and durations; use `theme/motion.ts` for script timing. Keep colour feedback and opt movement in under `prefers-reduced-motion: no-preference`.
- Inline style literals and script writes set only `--custom` properties. Do not use `CSSProperties` objects, spread props onto DOM elements or write custom `React.memo` comparators.
- Keep avatar geometry in `Avatar.css` and `avatarConcentric.css`. Do not clip avatars or set corners on hosts or in keyframes. Use `RolePortrait` with `getRolePortrait` (512px); the dealt reveal uses `getRevealCardPortrait` (1024px). Register other image owners in `IMAGE_OWNERS`.
- Keep deployed assets on `WEB_ASSET_BASE` and public manifest/icons same-origin. Load every image in CORS mode (`crossOrigin="anonymous"` on `<img>`/SVG `<image>`, `createCorsImage` in script, `crossorigin` in `index.html`; draw pictures as elements, not CSS `url()` backgrounds, which load no-cors): the CDN omits `Vary: Origin`, so a no-cors cached copy breaks later CORS loads of the same URL. The app icon is `AppIcon`. Use `TESTIDS` from `packages/web/src/testids.ts` for shared selectors.
- Fix lint violations at source. Prune obsolete suppressions with `pnpm run lint --prune-suppressions` or `pnpm run lint:css:suppress`; do not add suppressions or custom rules.

## Overlays

- Decide → `DecisionDialog` with actions. Pick/filter → `PickerSheet`. Read → `InfoSheet`. Long content, tabs or forms → `PanelDialog`. Role introductions use `RoleIntroDialog` via identity `intro`.
- Set panel `height` (`fit`, `expandable`, `full`) and `unsavedChanges` (`null` without edits). Declare drafts via `useDeclareUnsavedChanges`; guard every close via `closeUnlessUnsaved`. Bottom sheets need `onClose`; center required steps.
- Push `PanelSubpage` instead of nesting panels. Use `PanelOrSubpage` for both contexts. Use `PanelDialogTabBar` for panel tabs and `TabList scope="section"` for section tabs.
- Keep stacking in `AppDialog.css`. Give `AppDialog`/`AppDrawer` parts only the classes listed in `components/dialogParts.mjs`, and set no `z-index` on a part elsewhere. Do not import shell primitives directly in pages or hand-build dialogs. Use the alert queue in `utils/alert.ts` and `toast` from `components/AppToaster.tsx`.

## Storage and failures

- Access Web Storage only in `platform/storage/localStorage.ts` and `utils/miniProgram.ts`; import the primitive only from services or platform.
- Use `loadDiscardableEntry` for drafts and assistant state. Keep render reads pure; run returned compare-and-delete in an Effect. Log invalid paths and codes, not stored content. Discard other scopes without logging. Validate writes.
- Throw on corrupt loss-sensitive records such as `GachaOperationStore`. Do not generalize settings storage exceptions to new stores.
- Use `log.extend('Module')` from `utils/logger.ts` with `(message, attributes, caught)`. Pass the error itself, including at React boundaries. Use scalar or homogeneous array attributes, `isCaughtError` for narrowing and `cause` when wrapping.
- Route failures via `handleError`; use `showActionAlert` for required action and `presentRoomCommandFailure` for room commands. Keep tone decisions in `classifyRoomCommandFailure`.
- Clamp the assistant bubble only to screen safe area. Do not move it for keyboards, action zones or room changes. Keep shared assistant code independent of room UI and games. Games supply `GameAssistant` content; Worker builds prompts.

## Admin and verification

- Replace history for sections, filters and pagination. Return to the opening non-admin URL including query/hash, or Home on direct entry.
- Open detail rows from non-control cells or focused Enter/Space. Keep controls independent and rows without details inert.
- Use shared components, compact density and layout-only `admin.css`. Do not add `--admin-*` tokens. Use fluid action tracks, full-width narrow actions, wrapping labels and 44px touch targets. Only tables scroll horizontally inside their containers.
- Separate word inventory summaries from submission cards. Filter by category with localized sorting and active counts including zero. Show accessible lifecycle status beside room codes (green active, red otherwise).
- For admin visual changes, run `corepack pnpm --filter @game-judge/web run dev:admin-mock` and inspect affected mobile and desktop widths. This does not replace tests.
- Run targeted web tests and typecheck, plus relevant build and style checks. For visible changes follow [visual approval](#visual-approval).
