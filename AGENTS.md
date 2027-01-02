# Working in WerewolfGameJudge

In-person games share a web client across browsers and WeChat web-view.

## Start here

1. Reuse a dedicated worktree visible in VS Code workspace and Changes. Leave other chats and worktrees alone.
2. Read skills and affected instructions from that checkout before editing, even if loaded elsewhere:
   [Engine](packages/game-engine/AGENTS.md) rules/commands, [Worker](packages/api-worker/AGENTS.md) authority/D1/deploy,
   [Web](packages/web/AGENTS.md) UI/admin, [E2E](e2e/AGENTS.md) browsers/workflows, [maintenance](docs/agent-config.md) instructions/skills.
3. Check relevant [primitives](docs/README.md#primitives), [ADRs](docs/README.md#adr), implementation and contracts. Correct conflicting instructions. Tests and precedent aren't approval.

For new tasks run `node scripts/agent-feedback.mjs begin` locally. If bound, keep the private task ID and [declare the outcome](docs/agent-feedback.md#task-owner) before replying. Report binding or delivery failures. Never enable collection implicitly.

Skills supplement rules, never grant permission. Apply only at their step.

- Diagnose defects first: `debug-issue`. Remote CI: `ci-recovery`. Production lookup: `query-prod-data` (read-only).
- Start/resume playable integration: `new-game`, not routine maintenance. Werewolf role: `new-role`; preset: `new-board`; read-only audit: `review-werewolf-addition`.
- Browser platform work: `modern-web-guidance` first. UI design, shared components or visual acceptance: `ui-design`.
- Unless explicitly asked to change the draggable 小助手 bubble itself, ignore it and its default overlap in [game UI work](docs/DESIGN.md#game-ui-review-scope) and omit both from titles, questions, progress updates, explanations and reports.
- Functional Playwright: `new-e2e-spec`; screenshots only: [screenshot gate](e2e/AGENTS.md#screenshot-gate). Apply [test admission](e2e/AGENTS.md#test-admission) first.
- Staged architecture review: `engineering-audit` from the project ledger. Manual local feedback: `engineering-feedback`.
- Substantial independent streams: `parallel-orchestration`. Keep one investigation together.
- Checks/commit/push: `quality-commit` through requested step only. Minor release PR: `minor-release`; other bumps: [release procedure](docs/DEPLOYMENT.md#release-process). Copy alone never authorizes release.

## Werewolf product scope

Automate only first night, dawn and sheriff election unless explicitly requested. Host handles later play; no persistent multi-night resources or full settlement. Describe full rules and limits on cards and in encyclopedia. No first-night placeholder for later abilities. Clarify ambiguous first-night interactions.

## Design interviews

During `grill-me`, record confirmations immediately in the design (create if needed). Separate decisions, questions and implementation status. Maintain [lasting decisions](docs/adr/template.md) through delivery.

## Reviewed text

Night or sheriff: [catalogue review](docs/catalogues/README.md). Run `pnpm run catalogue:check <id>`, inspect complete candidate and diff, report every change separating counts and sentences. Confirm new/reworded sentences and unresolved rules before committing. Only after review run `pnpm run catalogue:update --reviewed <id>` locally and recheck. Neither CI nor `-u` approves.

## Put changes in the right layer

- Engine decides rules and settlement; Worker Durable Objects commit atomically and broadcast; Web renders viewer projections.
- Infrastructure: `platform/`; games: `games/<id>/`; cross-game: Engine `product/`, Worker and Web `features/`. No Worker `product/` root. Never import another game; across packages use engine game `public` only.
- Reuse existing helpers and current shapes. No obsolete clients or read-time migrations unless requested. Fail fast on invalid state; surface actionable errors through owning logger and pipeline, not silent defaults or `console.*`.
- Production TS assertions: `as const` only. Preserve `roomCode`, `seat`, `hostUserId`, `isPityTriggered`, `userId`. See `contracts/architecture.contract.test.ts` and `eslint.config.mjs`.
- Test behavior, edges and contracts, not implementation or lint. Root scripts use Vitest, not `node:test`.

## Commands

From worktree root use `.nvmrc` and pinned pnpm (`corepack pnpm` if different). [Command reference](docs/agent-config.md#commands).
Use only local D1. Never print, edit or commit local secrets. Use `pnpm run dev` reported URLs.
Set `CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false` for local tests.

## Verify and report

- After implementation run targeted tests, affected types/builds, changed-file ESLint (including scripts) and Prettier, `tsc --noEmit` and Knip for code. Documentation only: relevant checks. Full quality and E2E in CI.
- Start long-running checks once and save logs and final exit codes. A tool timeout is not a check failure. Inspect the original process, logs and exit status first. Rerun only the necessary scope when a confirmed failure needs retesting, relevant inputs changed or the result cannot be recovered.
- Cover `origin/main...HEAD` plus local and untracked files. Repeat lint, format and affected types across the branch after base changes.
- Before ordinary pushes run `pnpm run preflight` on clean HEAD; supply dynamic/file-based test paths. A changed root ESLint config requires full lint. Check affected packages separately. CI never trusts local results.
- Visual delivery only: follow [design authority](docs/DESIGN.md#design-authority). Get one user confirmation from completed Playground captures, then [review same-revision GitHub Actions candidates per image in Playground](docs/game-ui-mock-design.md#visual-preview-ci). No routine Docker probe or pre-push preview.
- Separate operation permissions; never change PR status without permission. [PR delivery](docs/game-ui-mock-design.md#pr-交付) defaults to Ready with acceptance summary. Draft for staged work runs non-browser checks but fails `ci-gate`. Follow full Ready CI through gate, failures, self-review and required independent review. User decides merge.
- Releases need full PR and main CI. Publish or recover only the gated main push SHA. Never tag locally.
- Use actual exit status and CI `conclusion`. Summarize counts, failures, excerpts, locations and unrun checks. Keep full failure logs on disk, report paths and read only failure sections.
