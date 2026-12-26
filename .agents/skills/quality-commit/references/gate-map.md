# Gate map

## Locally, scoped (this skill's default)

Follow [root commands](../../../../AGENTS.md#commands) for targeted tests, affected types and builds, ESLint, Prettier, Knip and applicable style checks. Lint Node scripts under `scripts/` as well as TypeScript. Fix only authorized paths. Do not add suppressions.

## Before pushing

Use the whole merge-base-to-HEAD diff, including deleted paths and both sides of renames. A root `eslint.config.mjs` change (or another supported root config extension) can affect untouched files. Preflight then runs `pnpm run lint` once, using the same program groups as CI, **instead of** incremental ESLint. Otherwise lint only surviving changed files. Keep formatting scoped, even on mixed branches. Either lint failure blocks delivery.

Apply [scoped checks](../../../../AGENTS.md#verify-and-report) on the final revision, including after merge or rebase. `pnpm run preflight` requires clean HEAD. It uses Vitest related tests and explicit generator inputs, migrations and tooling contracts. Supply additional ordinary test paths for dynamic or file-based consumers. Real generator copies run separately in CI.

## Automatically, on commit and push

- [Pre-commit](../../../../.husky/pre-commit) runs lint-staged using [root configuration](../../../../package.json). TypeScript and MJS get ESLint and Prettier; Web CSS gets Stylelint and Prettier; JSON, Markdown and YAML get Prettier.
- [Commit message](../../../../.husky/commit-msg) enforces [commit rules](commit-rules.md).
- [Pre-push](../../../../.husky/pre-push) runs TypeScript, Knip and Stylelint. Only the local static result for matching clean HEAD and context can be reused; other pushes run uncached. Never bypass hooks.

## In continuous integration, the full gate

[PR](../../../../.github/workflows/ci-pr.yml) and [main](../../../../.github/workflows/ci.yml) require both [static checks](../../../../.github/workflows/ci-static.yml) and the [test matrix](../../../../.github/workflows/ci-tests.yml) through `ci-gate`. This includes functional and visual coverage. Neither local aggregate command (`quality`, `e2e`) is the CI executor or required by this skill. See [release PRs](../../../../docs/DEPLOYMENT.md#release-process) for publication boundaries.
