# Helpers and pages inventory

Verified by reading export lists at drafting time. If a name below is
missing, the helper changed — read the file, do not guess a replacement.

## Layout

```
e2e/
  fixtures/app.fixture.ts
  helpers/ budgets.ts, command-frames.ts, decrypto.ts, diagnostics.ts, home.ts,
           image-sharing.ts, multi-player.ts, night-driver.ts, night-setup.ts,
           prompts.ts, resilience.ts, test-events.ts, toasts.ts, ui.ts, waits.ts
  pages/ BoardPickerPage.ts, ConfigPage.ts, DecryptoRoomPage.ts, FibConfigPage.ts,
         FibRoomPage.ts, HomePage.ts, NightFlowPage.ts, PictionaryConfigPage.ts,
         PictionaryRoomPage.ts, RoomPage.ts, RulesPage.ts, SecrethitlerRoomPage.ts,
         SheriffElectionPage.ts, SpotmatchRoomPage.ts
  reporters/failureBundle.ts
  specs/ *.spec.ts (plus demo.spec.ts.tmpl, not a runnable spec)
```

The helper-ownership tree in `e2e/helpers/README.md` lists the core
helpers only; this inventory is the complete one.

## Fixtures — `app.fixture.ts`

Specs import `test` and `expect` from here, never from
`@playwright/test`. Every page gets its command-frame observation
before its first navigation, and the report gets each page's recent
frames and command timings.

- `test` with an `app` fixture: one logged-in page on the home screen.
- `createPlayerContexts(browser, count)`: one context per player
  (index 0 = host), each logged in; returns `{ pages, diags, contexts }`.
  Manually created contexts do not inherit the config `use` block, so
  the fixture pins `CONTEXT_ACTION_TIMEOUT_MS` and
  `CONTEXT_NAVIGATION_TIMEOUT_MS`.
- `createColdRoomContext(browser, roomCode)`: a fresh context that
  opens a room URL before any home navigation.
- `createBareContext(browser)`: a context with no navigation, for
  flows that start elsewhere.
- These factories are the only places that open contexts; ESLint
  rejects `browser.newContext()` elsewhere.

## Helpers

| File                | Exports (entry points)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `command-frames.ts` | `awaitCommit(page, match, trigger)` — the only wait for a room command: presses the key (or finds a self-sent command by `{ since, emitBudgetMs }`), waits for the server's decision, requires a committed success and returns a receipt (`state`, `next`, `uiMessage`); matchers `isAudioAck`, `isRoleViewed`, `isRolesAssign`, `isGameBegin`, `isGameRestart`; `markBeforeNarration` + `awaitNarrationReleased` for host narration; `gateCommandFrames` to hold frames for in-flight assertions; `commandFramesOf`.                                                                                              |
| `budgets.ts`        | Every wait number with its reason: `UI_SETTLE_MS` (the default expect timeout), `BROADCAST_SETTLE_MS`, `TIMED_ADVANCE_MS`, `RECONNECT_TIMEOUT_MS`, `FIRST_LOAD_TIMEOUT_MS`, `POLL_INTERVAL_MS`, night bounds, and constants imported from product code (`SETTLE_COUNTDOWN_MS`, `REPLAY_LADDER_MS`, client API timeout).                                                                                                                                                                                                                                                                                            |
| `test-events.ts`    | `recordTestEvent(source, message)` — a helper's event log, attached by the fixture.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `diagnostics.ts`    | `setupDiagnostics(page, label)` — forwards only `[DIAG]` and error-level browser logs; the single sanctioned `console.*` forwarder in E2E tooling.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `home.ts`           | `suppressVersionAnnouncement`, `waitForAppReady`, `startRoomCreation`, `selectGameMode`, `ensureAnonLogin`, `extractRoomCode`, `enterRoomCodeViaNumPad`.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `multi-player.ts`   | `setupNPlayerGame`, `setupNPlayerGameWithRoles`, `viewRoleWithRetry`. Seat-readiness gate lives here.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `night-setup.ts`    | `withSetup(browser, { playerCount, configure }, body)` — one independent room per call, contexts closed in `finally`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `night-driver.ts`   | Role lookup and room anchors; `waitForRoleTurn`, `waitForStepAndSettle`, `waitForNightEnd`; seat (`clickSeatAndConfirm`), multi-select, magician and wolf-vote actions; group-confirm reveal helpers; `dismissPrompt`, `confirmNightAction`, `clickNightButton`, `chooseFirstEnabledBottomCard`, `viewLastNightInfo`. Submissions go through `awaitCommit` (`STEP_SUBMIT`). Required actions throw on failure; `tryClickAdvanceButton`, `tryClickNightButton`, `waitForRoomStep`, and `isNightEnded` remain boolean probes. Readiness reads the header anchors (phase, step, narration), never prompt transitions. |
| `prompts.ts`        | A prompt is the alert dialog or the action zone asking in place; one API for both: `readPromptText(page, title)`, `readOpenedPromptTitle`, `pressPromptButton({ title, buttonIndex, buttonLabel?, command })`, `confirmPrompt(page, title, command)`, `pressPromptPrimary({ title, command })`, `sweepPromptPrimary` (scan helpers; captures the prompt's identity and leaves replacements untouched), `promptPrimaryButton` (null when no buttons), `isPromptOpen`, `expectNoPrompt`. `command` is required (`null` only when the button sends none); presses await its commit. No signature takes a timeout.     |
| `ui.ts`             | `gotoWithRetry`, `anySeatTestId`, `dismissDialogByOutsideClick`, `screenshotOnFail`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `waits.ts`          | `waitForRoomScreenReady(page, { entry: 'created' \| 'other' })`, `ensureConnected`, `waitForLinkLive`, `linkStatusBanner`, `isDisconnected`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `image-sharing.ts`  | `downloadReviewImage(shareControl, filename)` (waits for the pre-captured review, asserts the download name and a real PNG), `readPngSize`, `expectWeChatImageShare`.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `resilience.ts`     | `setOffline`, `setPageHidden`, `dropRoomSockets`, `seatOfflineIndicator`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## Pages

Page objects own selectors and user actions: `HomePage`,
`ConfigPage`, `RoomPage`, `BoardPickerPage` (`selectTemplate`,
`selectDefaultTemplate`, `waitForReady`), `NightFlowPage`
(`runNightFlowLoop`), `SheriffElectionPage`, `RulesPage`, and the
per-game `FibConfigPage`, `FibRoomPage`, `PictionaryConfigPage`,
`PictionaryRoomPage` (room pages extend `RoomPage`).

`ConfigPage.configureCustomTemplate({ wolves, villagers, goodRoles,
wolfRoles, specialRoles })` deselects the default special roles,
zeroes the wolf/villager steppers, then enables exactly the requested
roles. Prefer it over hand-clicking config controls in a new spec.

## Failure evidence

`e2e/reporters/failureBundle.ts` writes one JSON bundle per shard
for tests ending failed/flaky (spec, title, status, error, attempts,
attachments, error-context file), with an empty list on green runs.
`scripts/e2e-failure-digest.mjs` renders the bundles into one
maintained PR comment (failures and flaky called out separately).
Investigation order: failure bundle / PR digest first, trace
second, CI job logs last and only for infrastructure-shaped
failures. See `e2e/helpers/README.md`, "Failure Investigation".
