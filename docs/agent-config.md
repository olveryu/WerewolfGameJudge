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

## Budgets

| File               | Limit                                                        |
| ------------------ | ------------------------------------------------------------ |
| Root `AGENTS.md`   | 150 lines and 32 KiB                                         |
| Nested `AGENTS.md` | 100 lines each                                               |
| `SKILL.md`         | 500 lines, body below 5,000 estimated tokens                 |
| Frontmatter        | Name up to 64 characters, description up to 1,024 characters |

Allowed keys: `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`. Keep the workflow readable; do not pack paragraphs into single lines to meet a budget.

## Validator purpose

Run `pnpm run validate:agents` from the repository root. Fix the source, not the limits.

- **Failures:** missing root instructions, budget or frontmatter violations, forbidden tool-specific files and provenance phrasing. Prose checks cover instructions, local skill Markdown, [design conventions](DESIGN.md) and this guide, excluding vendored skills.
- **Reference failures:** in the same maintained scope, use Markdown links or code spans/blocks for concrete files under `src/`, `packages/`, `scripts/`, `contracts/`, `e2e/`, `docs/`, `agents/` or `.agents/`. Local Markdown links resolve only from the containing document, never by searching for a same-named skill script. Bare `references/` paths resolve from the skill; bare `scripts/` paths may refer to a repository or skill script. The generated `packages/web/dist` directory need not exist.
- **Command failures:** literal `pnpm run <script>` (including `corepack`), `npm run <script>` and exact `pnpm --filter <workspace-name> run <script>` in code are checked against root or package manifests. This does not interpret shell variables, arbitrary filters, shorthand or `exec` binaries.
- **Warnings:** ambiguous path mentions in prose and other documents. Avoid relying on bare filenames, placeholders or globs for validation. Archive and vendored findings are counted separately, not promoted to failures or mixed with current warnings.
- **Information:** duplicate top-level headings. The validator does not prove symbol names, counts, Markdown anchors, product intent or actual skill discovery.

Change [the validator](../scripts/validate-agent-files.mjs) only for a documented contract. Update [its tests](../scripts/validate-agent-files.test.mjs) and run `pnpm run test scripts/validate-agent-files.test.mjs` when changing behavior.

## How to verify loading

Start a fresh session in the intended checkout. Confirm the root file, the relevant nested instructions and the selected skill path. Try a neighboring task too: a preset should select `new-board`, not `new-game`.
If a file is missing, check placement, frontmatter and checkout before relying on it. A successful load proves discovery in that session only.
