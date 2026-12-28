# Working in WerewolfGameJudge

This is a multi-game judge for in-person play. The same web client runs in browsers and the WeChat mini-program web-view.

## Start here

1. For changes, create a separate Git worktree visible in the session's VS Code workspace and Changes view. Reuse it for follow-ups. Leave other chats and worktrees alone.
2. Read instructions and skills from that worktree, even if a loader supplied another checkout. Read each affected area's file before editing. Skills supplement, not replace, area rules.
3. Check the deciding implementation and contract tests. If these instructions disagree with them, correct the instructions. Do not treat old counts, examples or a passing test as product approval.

| Change                                           | Read first                                |
| ------------------------------------------------ | ----------------------------------------- |
| Rules, commands, codecs, settlement              | [Engine](packages/game-engine/AGENTS.md)  |
| HTTP, room authority, D1, migrations, deployment | [Worker](packages/api-worker/AGENTS.md)   |
| Player UI, room flow, admin                      | [Web](packages/web/AGENTS.md)             |
| Playwright, visual baselines, test workflows     | [E2E](e2e/AGENTS.md)                      |
| Instructions or skills                           | [Maintenance guide](docs/agent-config.md) |

Choose the primary workflow by task. Diagnose defects with `debug-issue` before fixing. Apply specialist guidance only to the relevant step; it never expands scope or grants approval.

- Start a playable game or resume its unfinished integration → `new-game`. For routine maintenance, follow the affected area and task instead. Werewolf character → `new-role`. Preset of existing roles → `new-board`. Read-only role or board audit → `review-werewolf-addition`.
- Playwright functional journey → `new-e2e-spec`. Screenshot-only work → [screenshot gate](e2e/AGENTS.md#screenshot-gate), not functional spec registration. Production lookup → `query-prod-data` (read-only).
- Staged engineering or architecture audit → [engineering-audit](.agents/skills/engineering-audit/SKILL.md). Resume from the project ledger, not a chat summary.
- Checks, commit or push → `quality-commit`, only through the requested step. Minor release PR → `minor-release`. For other bumps use [release procedure](docs/DEPLOYMENT.md#release-process). Drafting copy does not authorize a release.
- Remote CI diagnosis or repair → [ci-recovery](.agents/skills/ci-recovery/SKILL.md).
- Consult `modern-web-guidance` first for browser platform work. It supplies technical guidance, not the task workflow or product decisions. Use [the docs index](docs/README.md) to locate the relevant design, not as a reading list.
- New UI, shared components, redesign or visual acceptance → [ui-design](.agents/skills/ui-design/SKILL.md). Scale the workflow to the change.

For substantial independent workstreams in any domain, use [parallel-orchestration](.agents/skills/parallel-orchestration/SKILL.md) from this checkout, not a second personal copy. It coordinates work only: domain rules still control sequencing, evidence and approvals. Keep a single investigation together.

## Product boundaries

### Werewolf product scope

Automate **first night, dawn and sheriff election only**. The in-person host runs later play. This limit does not apply to other games.

Describe full rules on role cards and in the encyclopedia, including later abilities and whole-game limits. A second-night-only ability gets no first-night action, not even a placeholder.
Do not add later rounds, persistent multi-night resources or full-game settlement unless explicitly requested. Clarify ambiguous first-night interactions, not settled scope.

### Design interviews

During `grill-me`, record confirmed decisions as they are made in the relevant design document; create one if needed. Before implementation, consolidate confirmed decisions, open questions and implementation status separately. Do not promote proposals to decisions.

### Reviewed text

For night or sheriff changes, follow [catalogue review](docs/catalogues/README.md). Run `pnpm run catalogue:check <id>` and inspect the complete candidate and diff in `.catalogue-reports/`.
Report every changed line, separating counts from sentences. Get confirmation for new or reworded sentences and unresolved rules before committing. Only after review run `pnpm run catalogue:update --reviewed <id>` locally and recheck. Neither Vitest `-u` nor CI approves a catalogue.

## Put changes in the right layer

- Engine decides transitions, rules and settlement. Worker Durable Objects commit atomically and broadcast snapshots. Web renders the viewer's projection. Do not duplicate decisions across layers.
- Keep shared infrastructure in `platform/` and game code in `games/<id>/`. Cross-game product logic belongs in Engine `product/`; Worker and Web use `features/` for feature-owned APIs and UI respectively. Follow each package's ownership boundaries; do not add a Worker `product/` root.
- Do not import another game. Access engine game code across packages only through its `public` entrypoint.
- Use current command and state shapes. Do not keep obsolete clients, state versions or read-time migrations unless explicitly requested. Reject invalid state and broken invariants immediately.
- Use existing helpers and verify behavior before changing it. Surface actionable failures through the owning logger and error pipeline, not silent defaults or `console.*`.
- Production TypeScript allows only `as const` assertions. Keep `roomCode`, `seat`, `hostUserId`, `isPityTriggered` and `userId` consistent. See `contracts/architecture.contract.test.ts` and `eslint.config.mjs`.
- Test changed behavior, concrete edge cases and required contracts. Do not duplicate lint, type checks or implementation details. Root script tests use Vitest (`scripts/**/*.test.mjs`), not `node:test`.

## Commands

Run from the worktree root using `.nvmrc` and the package manager pinned in `package.json`. Use `corepack pnpm` if the shell's `pnpm` differs. Replace placeholders; `<package>` is `@game-judge/game-engine`, `@game-judge/api-worker` or `@game-judge/web`.

| Task                                        | Command                                                                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Local Worker + Vite                         | `pnpm run dev`                                                                                                                  |
| Local D1 setup (automatic on dev startup)   | `pnpm --filter @game-judge/api-worker run db:migrate:local` then `pnpm --filter @game-judge/api-worker run db:seed:local`       |
| Root contracts or scripts                   | `pnpm run test <paths>`                                                                                                         |
| Package tests                               | `pnpm --filter <package> run test <paths>`                                                                                      |
| Root, web or Worker types                   | `pnpm run typecheck` or `pnpm --filter <package> run typecheck`                                                                 |
| Engine build or web build with gzip budgets | `pnpm --filter <package> run build`                                                                                             |
| Changed files                               | `pnpm exec eslint --no-warn-ignored <files>` and `pnpm exec prettier --ignore-unknown --check <files>`                          |
| Types and unused code                       | `pnpm exec tsc --noEmit` and `pnpm run knip`                                                                                    |
| Styles                                      | `pnpm run lint:css`                                                                                                             |
| Instructions                                | `pnpm run validate:agents`                                                                                                      |
| After workflow `uses:` edits                | `gh actions-lock` then `gh actions-lock --verify`                                                                               |
| Single spec                                 | `gh workflow run e2e-single-spec.yml --ref <branch> --field spec=<file>`                                                        |
| Scaffold game                               | `pnpm new-game <gameId> <features>` (see `new-game`)                                                                            |
| Release PR                                  | [Confirm the Chinese announcement and review the version and changelog together](docs/DEPLOYMENT.md#release-process)            |
| Scoped local checks on clean HEAD           | `pnpm run preflight` followed by any additional related test paths relative to the repository root                              |
| Optional local suite                        | `pnpm run test:local` (three packages and ordinary root tests); `pnpm run test:integration` (real generator copies)             |
| Full CI                                     | [Static checks](.github/workflows/ci-static.yml) and [test matrix](.github/workflows/ci-tests.yml), not local aggregate scripts |

Use only local D1 for development. Keep local auth keys in ignored Worker files; do not print or commit them. The dev launcher selects available ports; use its reported URLs.

## Verify and report

- Follow [scene reuse and test admission](e2e/AGENTS.md#test-admission) before adding browser coverage.

- Use [design authority](docs/DESIGN.md#design-authority), not historical tests or screenshots. For visual delivery, obtain one user design confirmation from completed Playground captures. The lead agent then owns [same-revision comparison and per-image acceptance](docs/game-ui-mock-design.md#visual-preview-ci) within that scope. Skip this step for nonvisual changes.
- Ordinary pushes require the scoped local checks below, not full local suites or preview runs. Report known failures and unrun checks. Keep operation permissions separate; never change an existing PR's status without permission.
- [PR delivery](docs/game-ui-mock-design.md#pr-交付) defaults to Ready with an acceptance summary. Use Draft as needed for large, staged work; Drafts run non-browser checks but fail `ci-gate`. Follow full Ready CI through `ci-gate`, failures, self-review and required independent review. The user makes the final merge decision.
- Release PRs require full PR and main CI. Only the main push workflow publishes the verified merge after its `ci-gate`. Never tag locally or substitute another revision.
- Preflight uses `vitest related --run` for static imports and changed tests. Generator templates, shared edits, formatting inputs and migrations select the generator contract; unrelated UI does not. Supply extra paths for dynamic or file-based dependencies. Lint Node scripts as well as TypeScript. Check affected package types and builds separately. Only static checks use Turbo's local cache. CI never consumes local evidence.
- For local tests set `CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false` so development `.env.local` does not override Worker test bindings. Do not edit local secrets.

- After implementation, run targeted tests and affected typechecks/builds, changed-file lint/format, `tsc --noEmit` and Knip for code changes. If the branch changes a root ESLint config (including removal or rename), preflight runs CI's `pnpm run lint` instead of changed-file ESLint. Formatting and test selection stay scoped. Use the relevant document checks for documentation-only work. Full quality and E2E belong in CI.
- Changed files include `git diff --name-only --diff-filter=d origin/main...HEAD` plus `git status --short`, including untracked files. After merging or rebasing onto main, repeat lint, format and affected typechecks for the entire set.
- Judge commands by their own exit status and CI by `conclusion`, not a pipe's last stage. Summarize in text. For failures, keep full logs on disk, print the path and read only the failure section. Report counts, excerpts and `file:line` references. Distinguish failed from not run.
