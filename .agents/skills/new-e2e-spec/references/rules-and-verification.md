# Seats and verification facts

## Seats and verification

Follow [player setup](../../../../e2e/AGENTS.md#arrange-players-and-selectors).
Use `createPlayerContexts` for each independent player. A scenario testing bot
behavior is not a reason to replace human contexts in a multiplayer journey.

## Playwright config facts

Check the [functional projects](../../../../playwright.config.ts) and the
spec's own viewport changes. A new player screen does not automatically need
a screenshot. Apply [test admission](../../../../e2e/AGENTS.md#test-admission):
reuse existing scenes and add a pixel reference only for a distinct visual
risk. Justify special dimensions and per-PR frequency separately.

## Single-spec trigger and verification

Use PR CI by default. For diagnosis or explicit acceptance follow
[single-spec verification](../../../../e2e/AGENTS.md#verify-one-functional-spec).
Check the [workflow's dispatch logic](../../../../.github/workflows/e2e-single-spec.yml)
before interpreting a run:

- For one functional journey, select the branch with `--ref`, pass the bare
  filename as `spec` and leave `weekly` off.
- The manual compatibility flag `weekly=true` selects the extended Playground sweep
  instead, even if `spec` names another file. It cannot verify that other spec.

Match the workflow, selected job, branch and head SHA to the request.
Only a completed run with `conclusion: success` passes, not a dispatch
or a piped watch command's exit status.

## Interaction rules and their sanctioned exceptions

From `e2e/helpers/README.md`, "Required Test Patterns":

- `page.waitForTimeout()` in new specs is polling cadence (`POLL_INTERVAL_MS`) only, except duration holds where the held duration is itself the test condition (listed in `e2e/AGENTS.md`).
- Never force a click to bypass actionability. Focus the blocked key, press
  Enter and assert the reason and unchanged state as in `e2e/specs/drawguess.spec.ts`.
  The [inventory script](../scripts/check-e2e.sh) fails on the literal text
  `force: true` in top-level `e2e/specs/*.spec.ts` files, even in comments.
  It misses `force:true` and calls in helpers. Its separate search for
  `NIGHT_STEP_ORDER_INTERNAL` in E2E TypeScript only prints matches.
  Inspect the actual interaction and helpers even when the script succeeds.
- A `.catch` or rejection handler that ignores its error is rejected
  by ESLint. Probe with `isVisible()` or a one-shot `evaluateAll`
  instead of catching a failed wait.
- No `console.log` in specs (`no-console` in `eslint.config.mjs`, exempted only in `e2e/helpers/diagnostics.ts` forwarding). Helpers log through `recordTestEvent`, which the fixture attaches.
- Do not commit `test.skip` / `describe.skip` / `test.only` or
  temporary `[DIAG]` output. The only related config gate is
  `forbidOnly`; skip detection by CI was not found.
- No `.isVisible({ timeout })` — none exists in the suite, and the
  timeout parameter is ignored by the framework.
- Wait on step/narration state rather than prompt transitions. Read step prompts
  by expected title. Press only the captured prompt (alert dialog or action
  zone) and wait for its closure or replacement; never let a locator retarget
  a replacement.
  Negative assertions require positive readiness evidence first.

## Non-determinism rule

Never assert a fixed value from a non-deterministic source:
`Math.random()`, `Date.now()`, random seeds, or generated ids.
Assert visible behaviour and relationships (present / absent,
ordered, counted from the rendered state), never a literal random
or time value. A failure that follows an intentional behaviour
change is classified, not auto-repaired. For an approved flow change,
update the affected spec and follow the verification guidance above.
