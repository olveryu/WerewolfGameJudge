# Maintaining agent instructions

This is a map for contributors, not another source of project rules. Edit the files agents actually read. Do not generate copies or add host-specific adapters.

## Layout

| If the instruction applies to…                        | Edit                                                                                                                                                 |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every task or a cross-package boundary                | [Root instructions](../AGENTS.md)                                                                                                                    |
| One area                                              | [Engine](../packages/game-engine/AGENTS.md), [Worker](../packages/api-worker/AGENTS.md), [Web](../packages/web/AGENTS.md) or [E2E](../e2e/AGENTS.md) |
| A repeatable task with an outcome                     | `.agents/skills/<name>/SKILL.md`                                                                                                                     |
| One branch of a workflow, examples or long checklists | That skill's `references/` directory                                                                                                                 |
| File layout, budgets or validation behavior           | This guide                                                                                                                                           |

For example, keep the D1 rebuild procedure in Worker instructions. A game generator workflow links to that procedure at the migration step; it does not copy it.

## Editing checklist

1. Find the existing owner and the deciding implementation or contract. Prefer a pointer to the live registry, manifest or config over a copied list, count or version.
2. State the action and its condition directly. Use “Do not …” for a rejected alternative. Keep confirmation steps; omit attribution, decision history, dates, quotes and PR numbers as justification.
3. For a skill, match the directory and `name` exactly. Write a one-line description identifying when to use it and the nearest non-match. Quote YAML strings containing a colon followed by a space.
4. Put the first action and stop conditions before expensive or irreversible steps. Include verification, failure handling and what to report. Link supporting material where it is needed. Keep vendored `modern-web-guidance` separate from local edits.
5. Check callers, heading links, command names and examples against the current worktree. Update this map when layout or checks change.

## Find an owner

Start with the relevant [primitive](README.md#primitives) and [decision](README.md#adr), then follow the implementation or contract, not a copy in another game. Register each new card or decision once under the matching heading in that index. Use one file per ID; keep paths relative to the card. Check incoming links and update affected consumers at delivery. See the [decision lifecycle](adr/template.md).

- Feature inputs and derivation: [generator](../scripts/lib/new-game/features.mjs), [identity and bots](../.agents/skills/new-game/references/capabilities-and-report.md#identity-and-bot-matrix).
- Unfinished integration: [report producer](../scripts/lib/new-game/report.mjs), [remaining steps](../.agents/skills/new-game/references/capabilities-and-report.md#integration-report-9-steps).
- Room guidance and takeover: [matrix](../packages/web/src/__tests__/roomGuidanceMatrix.contract.test.ts), [controller](../packages/web/src/features/room/controllers/useBotTakeover.ts).
- Package boundaries: [architecture contract](../contracts/architecture.contract.test.ts).
- Test selection: [preflight](../scripts/lib/preflight.mjs), [visual impact](../scripts/lib/visualImpact.mjs).
- Visual approval and delivery: [comparison](game-ui-mock-design.md#visual-preview-ci), [PR](game-ui-mock-design.md#pr-交付).
- Local engineering evidence: [opt-in procedure](agent-feedback.md).

## Commands

Use `@game-judge/game-engine`, `@game-judge/api-worker` or `@game-judge/web` for `<package>`.

- `pnpm run dev` sets up local D1. Manual: `pnpm --filter @game-judge/api-worker run db:migrate:local` then `pnpm --filter @game-judge/api-worker run db:seed:local`.
- `pnpm run test <paths>` or `pnpm --filter <package> run test <paths>`. Optional suites: `pnpm run test:local` and `pnpm run test:integration` (real generator copies).
- `pnpm run typecheck` or `pnpm --filter <package> run typecheck` (Worker/Web); `pnpm --filter <package> run build` (Engine/Web).
- `pnpm exec eslint --no-warn-ignored <files>` or `pnpm run lint` for any root ESLint config change including rename/removal. `pnpm exec prettier --ignore-unknown --check <files>`, `pnpm exec tsc --noEmit`, `pnpm run knip`, `pnpm run lint:css`.
- `pnpm run preflight --plan [tests...]` explains selection including local edits. Remove `--plan` for clean execution. Pass ordinary test paths from repository root for dynamic inputs. Vitest related follows static imports; generator inputs trigger its contract. Only static checks use local Turbo cache.
- Workflow `uses:` changes: `gh actions-lock` then `gh actions-lock --verify`. [Single spec](../e2e/AGENTS.md#verify-one-functional-spec); [static CI](../.github/workflows/ci-static.yml) and [matrix](../.github/workflows/ci-tests.yml).
- `pnpm new-game <gameId> <features>` via [new-game](../.agents/skills/new-game/SKILL.md).

## Budgets

| File               | Limit                                                        |
| ------------------ | ------------------------------------------------------------ |
| Root `AGENTS.md`   | 65 lines, 1,600 o200k_base tokens and 32 KiB                 |
| Nested `AGENTS.md` | 100 lines each                                               |
| `SKILL.md`         | 500 lines, body below 5,000 estimated tokens                 |
| Frontmatter        | Name up to 64 characters, description up to 1,024 characters |

Allowed keys: `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`. Keep the workflow readable; do not pack paragraphs into single lines to meet a budget.

Measure with `node scripts/agent-budget.mjs < AGENTS.md` and `git show origin/main:AGENTS.md | node scripts/agent-budget.mjs` (an over-budget baseline prints counts then fails). The root cap allows maintenance room over the routed text, not an arbitrary universal line count. This is local BPE (`gpt-tokenizer` 3.4.0), not actual host loading, cache use or a bill. Include any newly needed reference reads and skill metadata in paired task comparisons.

Static PR CI runs the base revision's root policy on the merge candidate blob before installing project dependencies. The bootstrap with no prior policy needs manual review. Review workflow, tokenizer and policy changes separately; land any authorized increase before using it. This does not protect against rewriting the workflow itself: independent required workflows or branch protections need repository administration.

## Validator purpose

Run `pnpm run validate:agents` from the repository root. Fix the source, not the limits.

- **Failures:** missing root instructions, budget or frontmatter violations, forbidden tool-specific files and provenance phrasing. Prose checks cover instructions, local skill Markdown, [design conventions](DESIGN.md) and this guide, excluding vendored skills.
- **Reference failures:** in the same maintained scope, use Markdown links or code spans/blocks for concrete files under `src/`, `packages/`, `scripts/`, `contracts/`, `e2e/`, `docs/`, `agents/` or `.agents/`. Local Markdown links resolve only from the containing document, never by searching for a same-named skill script. Bare `references/` paths resolve from the skill; bare `scripts/` paths may refer to a repository or skill script. The generated `packages/web/dist` directory need not exist.
- **Command failures:** literal `pnpm run <script>` (including `corepack`), `npm run <script>` and exact `pnpm --filter <workspace-name> run <script>` in code are checked against root or package manifests. This does not interpret shell variables, arbitrary filters, shorthand or `exec` binaries.
- **Warnings:** ambiguous path mentions in prose and other documents. Avoid relying on bare filenames, placeholders or globs for validation. Archive and vendored findings are counted separately, not promoted to failures or mixed with current warnings.
- **Information:** duplicate top-level headings. The validator does not prove symbol names, counts, Markdown anchors, product intent or actual skill discovery.
- **Knowledge failures:** index and title IDs must match filenames; single-line labelled fields require live local file links for evidence, implementation, examples, verification and decisions. Only superseded records link a successor, using its exact ID as label and sibling filename as target. Chains must be acyclic and end in an accepted or subsequently deprecated decision. Relative inline links are checked for local targets; CI's offline link job checks fragments. Neither check establishes semantic relevance, historical approval or the completeness of a map.

Change [the validator](../scripts/validate-agent-files.mjs) only for a documented contract. Update [its tests](../scripts/validate-agent-files.test.mjs) and run `pnpm run test scripts/validate-agent-files.test.mjs` when changing behavior.

## How to verify loading

Start a fresh session in the intended checkout. Confirm the root file, the relevant nested instructions and the selected skill path. Try a neighboring task too: a preset should select `new-board`, not `new-game`.
If a file is missing, check placement, frontmatter and checkout before relying on it. A successful load proves discovery in that session only.
