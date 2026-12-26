# Gate map

Gate split, verified against `package.json` scripts, `.husky/pre-commit`, `.husky/commit-msg`, `.husky/pre-push`, and the CI entry points and shared workflows in `.github/workflows`.

## Locally, scoped (this skill's default)

| Check                    | Command                                                                                                                                                         | Runs when                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Targeted tests           | The test script of the package that owns the changed code (root Vitest for `contracts/` and `scripts/`, or the Vitest suite of the changed package)             | Scoped check for the changed area                                     |
| Type check, changed area | `npx tsc --noEmit` (root configuration: `contracts/` and root configs) or the owning package's `typecheck` script (`@game-judge/web`, `@game-judge/api-worker`) | Scoped check, and the root form automatically before push (see below) |
| Lint fix, approved files | `pnpm exec eslint --fix <approved-existing-files>`                                                                                                              | Step 3, approved files only                                           |
| Format, approved files   | `pnpm exec prettier --write <approved-existing-files>`                                                                                                          | Step 3, approved files only                                           |
| Dead-code check          | `npx knip`                                                                                                                                                      | Scoped check, and automatically before push (see below)               |

The scoped set covers the changed area; `tsc --noEmit` and `knip` also run automatically before push (see below).

## Before pushing

Apply [scoped local checks](../../../../AGENTS.md#verify-and-report) on the final revision, including after merge or rebase. PR CI owns full unit/integration, functional and visual coverage. Local `pnpm run test:all` is optional for ordinary pushes and mandatory on release candidates.

## Automatically, on commit and push

Commit-time automation (`.husky/pre-commit`) runs the staged-file formatter and linter over staged files only:

- TypeScript files: `eslint --fix --max-warnings=0 --no-warn-ignored` then `prettier --write`.
- JSON, Markdown, and YAML files: `prettier --write`.
- Web stylesheets (`packages/web/**/*.css`): `stylelint --fix` (`stylelint.config.mjs`, with `stylelint-suppressions.json`) then `prettier --write`.

The configuration for that staged-file behaviour lives in the `lint-staged` section of `package.json`.

The commit-message check (`.husky/commit-msg`) runs the commit-message linter over the message being committed. See `references/commit-rules.md` for the enforced rules.

`pnpm run preflight` checks changed files and runs `vitest related --run` per affected project, excluding real generator copies. Explicit test paths join the same run. The push hook uses Turbo's local cache for `preflight:static` only on clean matching pushed commits, keyed by task inputs, HEAD, main ref and tool environment. Otherwise it runs these checks directly without browser or test suites:

```bash
pnpm exec tsc --noEmit
pnpm run knip
pnpm run lint:css
```

All three run; the hook stops at the first failure. `lint:css` runs Stylelint over `packages/web/**/*.css` with `stylelint.config.mjs` (`stylelint-declaration-strict-value`, `stylelint-value-no-unknown-custom-properties` and built-in rules); existing problems are recorded per file and rule in `stylelint-suppressions.json` (Stylelint bulk suppressions), and more problems than recorded fail. The web TSX rules of the UI drift lock (inline style keys, script style writes, `CSSProperties`, prop spreading onto DOM elements, package adapters through `no-restricted-imports`) are part of `eslint.config.mjs` and run with every ESLint run; their existing problems are in `eslint-suppressions.json` (ESLint bulk suppressions), and an entry no longer needed fails `pnpm run lint` until pruned with `--prune-suppressions`. Neither file may gain entries: fix the code.

The check files are installed by the `prepare` script (`husky`) in `package.json`.

## In continuous integration, the full gate

The full gate is the `quality` script in `package.json`:

```bash
turbo run build typecheck lint knip format test && pnpm run validate:agents && pnpm run lint:css
```

The turbo portion runs `build` (the game-engine build and the web build with its bundle budgets; the root and worker packages have no `build` script), `typecheck` (root and worker type checks after the engine build via `dependsOn` in `turbo.json`; the web type check maps the engine to its source through `tsconfig.json` paths), `lint`, `knip`, `format`, and `test` (the root contracts and script tests, and every package's test script, after the build). The trailing steps are `pnpm run validate:agents`, then Stylelint (`lint:css`) (`package.json` scripts).

Continuous integration additionally splits the work into separate jobs: a quality job (turbo build, typecheck, and dead-code check, plus the agent-file check), a lint job (ESLint, Stylelint and format) running in parallel, a links job (lychee over every Markdown file outside `docs/archive/`, local links, images and anchors only, configured in `lychee.toml`), an `actions-lock` job (GitHub's official verify action, `gh actions-lock --verify`, over `.github/workflows/actions.lock`), sharded unit-test jobs for the root contracts and script tests plus engine (`test-root`), web (`test-web`) and for the worker (`test-api-worker`), a catalogue job (`catalogues`), a web-build job, and an end-to-end matrix that runs every spec exactly once. A single required gate job, `ci-gate`, requires both workflows to report success for every required job and fails unless all of them succeed. End-to-end is not part of the `quality` script. Deployment jobs run only when the gate job succeeds on the main branch: `deploy-api-worker` needs `ci-gate`; `deploy-frontend` needs `ci-gate` and `deploy-api-worker`; `deploy-miniapp` needs `ci-gate`. The screenshot gate `e2e-visual` (`e2e/visual`, run by `scripts/e2e-visual.mjs` in the pinned Playwright image through `e2e-run.yml` with suite `visual`) is also required by `ci-gate`. (Job names in the CI entry points and shared workflows in `.github/workflows`: `quality`, `lint`, `links`, `actions-lock`, `test-root`, `test-api-worker`, `catalogues`, `build-web`, `e2e`, `e2e-visual`, `ci-gate`.)

## What runs nowhere in this skill

- No end-to-end run is required by this skill. Run an end-to-end spec only when the change touches room or realtime behaviour and the relevant spec is the scoped check for it.
- No full local quality run is required.
