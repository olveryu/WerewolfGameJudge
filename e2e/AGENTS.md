# End-to-end tests

Use `new-e2e-spec` for functional spec changes. Start with [helper conventions](helpers/README.md). Use lower-level tests for rules that do not require real browser interaction.

## Arrange players and selectors

- Import `test` and `expect` from `e2e/fixtures/app.fixture.ts` for functional and visual tests. Use fixture factories only, never direct `browser.newContext`.
- Create one independent storage context per player through `createPlayerContexts`. Index 0 is host. Do not replace human contexts with bots.
- Keep scenario intent in specs, selectors and actions in page objects, and shared business flows in domain helpers.
- Locate with `getByTestId(TESTIDS.x)` from `packages/web/src/testids.ts` or `anySeatTestId`. Do not use literal IDs, `locator`, text or role selectors. Assert copy and accessible names on the located element; check absence on a ready test-ID root.
- Use `RoomPage.roomAction` for both action-zone keys and menu entries. Stages have no zone. Read dialog and inline prompts by title through `e2e/helpers/prompts.ts`.
- For night readiness wait for header step, narration anchors and seat `data-inert`, not prompt changes. Do not force clicks. Focus a blocked key and press Enter to prove it stays blocked.

## Server-confirmed actions

Choose the wait from the cause of the change. Declare the expected command **before** interaction.

| Cause                                        | Synchronization                                                                                                                                                        |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| This page submits                            | Use `awaitCommit` from `e2e/helpers/command-frames.ts`, then assert UI with `receipt.uiMessage(...)` and no numeric timeout.                                           |
| Automatic submission, such as host audio ack | Use `awaitCommit(page, matcher, { since, emitBudgetMs })` with a named budget.                                                                                         |
| Other page or scheduled advance              | First wait for the initiating receipt, header anchors plus domain timing, or `awaitNarrationReleased`. Then allow `BROADCAST_SETTLE_MS` plus applicable domain timing. |
| Short countdown or reveal                    | Assert the window on one page. Assert the resulting state on others.                                                                                                   |
| No command expected                          | Observe absence for the whole interval, as in `e2e/helpers/phase-expiry.ts`. Do not infer submission from frame counts or toast races.                                 |

Keep wait values and reasons in `e2e/helpers/budgets.ts`. Use `page.waitForTimeout` only for `POLL_INTERVAL_MS` cadence or a duration under test (resilience holds, offline deadline expiry, role-chip long press).
Do not swallow rejections, focus or skip tests. Attach evidence with `testInfo.attach()`; only `e2e/helpers/diagnostics.ts` uses console logging.

## Verify one functional spec

Use ready PR CI by default. Drafts defer browser checks; use the independent Single Spec workflow below for authorized functional diagnosis or acceptance, not on every push.

1. Register each spec exactly once in the `e2e` matrix in `.github/workflows/ci-tests.yml`. Run `pnpm run test contracts/ciE2eCoverage.contract.test.ts` for matrix changes.
2. With local servers available, use `pnpm exec playwright test e2e/specs/<file>` for local feedback. Desktop and small-mobile projects are functional checks, not design targets. The desktop window (1280×720) renders the split room arrangement; a spec whose flow differs in the one-column arrangement gives one player a portrait phone window (`page.setViewportSize`, as in `pictionary.spec.ts`) so one room covers both. Branch on the rendered `data-arrangement` (`RoomPage.arrangement()`: the room content, or a canvas task frame for a drawing step), never on a copy of the viewport rule.
3. On the published branch run `gh workflow run e2e-single-spec.yml --ref <branch> --field spec=<file>` with the bare filename. Do not push without authorization.
4. Inspect `gh api repos/{owner}/{repo}/actions/runs/<run-id>`. Match workflow, `head_branch` and `head_sha` to the requested revision. Only completed `conclusion: success` passes. A dispatch, piped watch or local pass is not CI evidence.

Run CI browsers in the official image matching `@playwright/test` via `scripts/lib/playwrightImage.mjs` and existing wrappers. Merge blob reports on the runner; do not install browser dependencies there.

On macOS the visual wrapper builds the cross-origin web bundle before starting Docker. Docker initializes ownership of an empty anonymous volume for the hoisted dependencies, then runs the frozen Linux install and tests as the caller. Keep this tree off tmpfs so multi-player browsers can use the memory. Wrangler bundles private copies of the Worker and engine sources, not the macOS share. The Worker database stays private to the run. `--rm` removes the volume. Allow registry access and group related comparisons in one invocation. Linux CI reuses its installed dependencies.

Prebuilt comparisons start their own Worker, Web and asset servers. The Worker uses the setup
script's local D1 with file watching disabled; live development keeps hot reload. An occupied port is a
setup error, not permission to compare another worktree's running app.
Playwright stops the API process group with SIGTERM. Miniflare runs its own cleanup and exits
with status 143 on that signal. Check port release after shutdown, not a zero exit status.

## Test admission

First check Playground (`/preview/?catalogue`) and the UI Gallery (`/__bench/ui`). A scene is an entry point, not a screenshot requirement. Reuse deterministic data and viewer setups without making Playwright depend on preview internals or vice versa.

Cover shared control states once in the Gallery; exercise layout and interaction in representative Playground consumers. For example, capture a dialog's disabled confirm state once, then check focus, reachability and dismissal in a room. Add a golden only for a distinct visual risk. Keep real multiplayer, authorization, reconnect and persistence journeys.

Name the regression, existing overlap and lowest reliable layer. Justify real browsers, each pixel reference, special dimensions and per-PR frequency separately. Prefer shared representatives over page × size products. Keep permissions, cross-player state, critical WebKit and accessibility blocking. Reserve extra breakpoints and resource trends for the [manual extended sweep](../docs/game-ui-mock-design.md#mobile-ui-quality-gate). Do not restore retired stress combinations or skip formal difference review.

## Visual preflight

Start with [Visual Preview CI](../docs/game-ui-mock-design.md#visual-preview-ci) for diagnosis or acceptance.
Do not probe Docker unless local diagnostics or local candidate generation are explicitly requested. It is not a push gate. To plan local diagnostics for committed
HEAD against the merge base, keep `origin/main` current and run `node scripts/visual-preflight.mjs`.

- Ordinary Markdown, unit tests and known non-UI Worker observability changes skip visual comparison.
- Run changed functional journeys, local UI and game consumers, and edited visual specs across their browser projects. Shared seats, dialogs and layouts require related cross-game captures.
- Global fonts, theme, rendering infrastructure, deleted visual specs and unclassified impact require full comparison. Deleted functional specs are retired unless still required; missing required journeys block execution before any runner starts. Helpers under `__tests__` may feed previews and screenshots; exclude test entries, not entire directories. Keep the [impact map](../scripts/lib/visualImpact.mjs) current when adding consumers.

For an explicit local run after scoped checks, append `--run` for clean HEAD or `--worktree`
to include local edits. This runs the selected journeys then pinned Docker comparisons with
one worker, no retries or baseline writes. Inspect and report failures. Local diagnostics
cannot replace CI, authorize changes or approve baselines.

## Screenshot gate

- For intentional UI changes default to GitHub Actions (`Full`, `update=true`) on the authorized branch. Reuse same-revision evidence and in-flight runs. Reproduce existing failures on their real fixtures first. Never repeat a strict run just to obtain candidates. PR and main remain strict.

- Follow [Web visual approval](../packages/web/AGENTS.md#visual-approval), including when fixing CI. The agent reviews each candidate against the user-confirmed design, not the old screenshots alone. Accept only clear in-scope differences without another user review; stop on ambiguity or changed intent.
- For explicit local comparisons run `pnpm run e2e:visual` through the pinned image, not host browsers. Use the [shared colour tolerance](visual-comparison/pixelBudget.ts) for raster noise only. Allow no above-threshold pixels or retries. Keep explicit geometry, clipping, control state, permission and accessibility assertions strict: anti-aliasing can mask edge changes.
- Follow the [representative matrix](../docs/game-ui-mock-design.md#mobile-ui-quality-gate). Tag secondary references `@viewports` and iPhone-specific cases `@webkit-iphone`. Preserve CI's cross-origin asset server and `failOnPageError`.
- In the `@webkit-iphone` project, when a screen runs an infinite animation on a blurred or blended layer and that motion is not under test, capture it with `reducedMotion: 'reduce'`. Cancelling such an animation races WebKit's compositor, so consecutive captures differ.
- Use `/__bench/ui` for shared controls, dedicated room-menu and stage-HUD routes for real geometry. Verify pressed keys with motion and axe contrast. Keep `GALLERY_REST_CONTRAST_GAPS` accurate; report existing exclusions.
- Put isolated controls in `components.spec.ts`, geometry in `layout.spec.ts` / `viewports.spec.ts`, and live flows in `journeys.spec.ts`. The visual config discovers every `e2e/visual/*.spec.ts`; do not maintain a second list in CI.
- Register fixed rooms in [Playground](../packages/web/preview/previewGames.ts), including viewer variants and clock inputs. Use the same embedded scene and readiness for PNGs and strict recapture, never JPEG thumbnails. Match the planned viewer and phase to the rendered session. Keep actual route, BGM, takeover and multiplayer checks on their production paths. Compare the actual title for every verified Playground projection and registered fixed production fixture, regardless of entry point. Hide only genuinely random fields in live journeys; use `randomText: 'hide'` under open sheets.
- Keep test-ID exceptions local to existing measurements: reveal readiness, HUD fit, Decrypto pinned geometry, sheet scroll rows and avatar probes. Wait for avatar geometry and image decoding; do not hide clipping, missing assets or timeouts.
- CI renders once. After shard, duplicate and missing checks, publish `visual-baselines` (full) or `visual-preview-candidates` (manual subset) before comparison. Review `visual-diff-review` through [Playground CI review](../docs/game-ui-mock-design.md#本地预览与清单) by default; the offline index is a backup. On render failure inspect the shard. A subset never replaces PR/main CI.
- Follow [Visual Preview CI](../docs/game-ui-mock-design.md#visual-preview-ci) for approval, candidate reuse and regeneration limits. Never hand-edit baselines to pass. Include before/after evidence.

## Investigate a failure

Start with the same-head failure digest and run summary. Check build, functional,
render/geometry, complete candidate and comparison separately. Categories are triage
hints; a missing result is not a pass. Successful shards list byte changes only,
not a pixel verdict or an approvable candidate. Inspect the named artifact and attempt.

Read the failure bundle or PR digest, then the trace, then CI logs for infrastructure failures. Separate regressions, intentional behavior changes, flakes and failures outside tests.
Preserve per-shard bundles and blob reports on every attempt. Keep attempt-specific artifact names and paths; use `scripts/lib/latestAttempt.mjs` per file and flag older evidence.
Keep failed and flaky tests distinct. Maintain one same-repository PR digest, summary only for forks, no mentions or issue changes.
