---
name: new-e2e-spec
description: 'Add or update a Playwright E2E spec: multi-context seats, night-driver patterns, and single-spec verification through the actions API. Use when adding or changing an E2E spec; never as a substitute for unit or contract tests.'
---

# New E2E spec

E2E specs prove visible behaviour in a real browser against a local
server. They are slow, flaky-prone, and expensive to verify — write
one only when unit and contract tests cannot prove the behaviour.
User-facing output is in Chinese; spec names and test titles use
English.

## When to use

Use when an existing spec must change with a behaviour change, or
when a new user-visible flow needs browser-level proof that no
lower-level test can give.

Do not use when:

- the behaviour is already covered by a unit or contract test, or
  could be — E2E is the last resort, not the default;
- no spec exists for the area — updating an existing spec is the
  normal case; a new spec needs a report first (a new game's spec
  skeleton stays a `.tmpl` until then);
- the change is a fix to product code — fix the product, classify
  the failure, and update the spec only if the behaviour
  intentionally changed;
- seats cannot be given independent browser contexts — the fixture
  gives one context per seat (`createPlayerContexts`).

## Must-read references

1. `references/helpers-pages.md` — fixtures, helpers, pages,
   failure evidence.
2. `references/patterns.md` — setup patterns, seat/role numbering,
   naming, required patterns.
3. `references/night-step-order.md` — current 37-step
   `NIGHT_STEP_ORDER`.
4. `references/rules-and-verification.md` — seats and verification
   facts, config facts, single-spec trigger, interaction rules, non-determinism.

## Steps

### 1. Decide: update, or report for a new spec

Check whether an existing spec covers the flow; if it does, change
that one spec and no other. If none does, report the proposal
(flow, why lower-level tests cannot prove it, seat count, pattern)
before creating a file. State the seat count up front: every seat
is one independent browser context.

### 2. Choose the pattern and the page objects

Pick the pattern from `references/patterns.md` before writing:
`withSetup` + night-driver for werewolf night flows,
`setupNPlayerGameWithRoles` for role-aware multi-player setup, the
`app` fixture for single-page flows. Use page objects for selectors
and actions; put shared business flows in the domain helpers, not
in the spec and not in generic primitives.

### 3. Write the spec

Drive the flow in `NIGHT_STEP_ORDER`, one role acting from its own
page. Import `test` and `expect` from `e2e/fixtures/app.fixture.ts`.
Navigate with `gotoWithRetry()`, wait with
`waitForRoomScreenReady(page, { entry })` and event-driven waits;
a submit key goes through `awaitCommit` before its effect is
asserted, and wait numbers come only from `e2e/helpers/budgets.ts`
(`e2e/AGENTS.md`, "Server-confirmed actions"), mark phases with
`test.step()`, and assert visible behaviour — what the player sees
and can do — not internal state. Keep the spec to scenario intent
and assertions; helpers own the mechanics. Never assert a fixed
value from a random or time source.

Register every spec in exactly one shard of the `e2e` matrix in
`.github/workflows/ci.yml`. `runs every E2E spec exactly once` in
`contracts/ciE2eCoverage.contract.test.ts` fails when a spec in
`e2e/specs/` is not listed, or a listed spec is missing or listed twice. Selectors come from `TESTIDS` in
`packages/web/src/testids.ts`.

### 4. Follow the interaction rules

- No `force: true`: no spec uses it, and `.agents/skills/new-e2e-spec/scripts/check-e2e.sh` reports any occurrence. Prove a blocked key does nothing by focusing it and pressing Enter (see `references/rules-and-verification.md`).
- `page.waitForTimeout()` in new specs is polling cadence (`POLL_INTERVAL_MS`) only, except duration holds where the held duration is itself the test condition (listed in `e2e/AGENTS.md`).
- `console.log` in a spec fails the `no-console` rule in `eslint.config.mjs` (exempted only in `e2e/helpers/diagnostics.ts`); attach evidence with `testInfo.attach()`.
- Skipped/focused tests are forbidden on CI by `forbidOnly` in `playwright.config.ts` (CI).

### 5. Verify with a single-spec run

Verify exactly the changed spec:

```sh
gh workflow run e2e-single-spec.yml --ref <branch> --field spec=<file>
```

Then verify through the actions API: the run's `head_branch` and
`head_sha` match the target branch and commit, and its `conclusion`
is the verdict. Do not judge the run from a piped watch command's
exit code. Locally, run the single spec with the standard config
(`pnpm exec playwright test e2e/specs/<file>`) before pushing when
the local servers are available.

### 6. Classify any failure before touching the spec

On a red run, investigate in order: failure bundle / PR digest,
then trace, then CI logs only for infrastructure-shaped failures.
Classify: real regression (fix the product), intentional
behaviour change (update the affected spec to the new flow and verify
that spec alone via the single-spec workflow), or flake (record the
exact error).

## Acceptance commands

```sh
.agents/skills/new-e2e-spec/scripts/check-e2e.sh .
pnpm exec vitest run contracts/ciE2eCoverage.contract.test.ts
gh workflow run e2e-single-spec.yml --ref <branch> --field spec=<file>
```

Acceptance is the actions-API `conclusion` for that run on the
correct branch and commit, not a local exit code and not a piped
watch result.

## Pitfalls

1. Writing `NIGHT_STEP_ORDER_INTERNAL` or pasting an old step order
   — the constant does not exist; the order lives in
   `roles/nightStepOrder.ts`.
2. Filling seats with automated players: the two existing bot steps
   (`drawguess.spec.ts`, `avalon.spec.ts`) exist; new specs use
   independent contexts per seat.
3. Judging a run from `gh run watch | tail` — the exit code is the
   pipe's, not the run's; read `conclusion` from the API.
