# Local engineering feedback

Developer tooling only. No background service, AI request, network, production binding, transcript reader or global configuration. Run in a trusted checkout with the pinned Node version. Use `node scripts/agent-feedback.mjs` (or `corepack pnpm run ae`) from that worktree.

## Copilot workspace hooks

Run `node scripts/agent-feedback.mjs enable-hooks` once per clone, not per worktree. This opts all linked worktrees into local collection; each needs the [workspace hooks](../.github/hooks/engineering-feedback.json) and script on its branch. Other clones have separate settings. `enable` selects managed input only. Do not count the same work via both sources.

Use the Copilot target in VS Code Agents, with the repository root as working directory. Check Workspace hooks in Customizations, start a **new** chat and request a harmless file read. In a terminal run the bounded `report` below. Verify a new `pendingSessions` entry with a start, tool success and turn stop. Missing events are not evidence of successful work. Check workspace trust, organization policy, Node availability and hook diagnostics. No hooks change permissions or request another turn.

The [Copilot hook format](https://docs.github.com/en/copilot/reference/hooks-reference) supplies raw JSON to the local process. Only hashed session identity, event kind, timestamp and checkout SHA are persisted. Counts describe deliveries, not distinct calls: there is no reliable call ID for pairing or deduplication. No prompt, transcript, arguments, result text, errors or tool names are stored. Token usage and exact tool durations are unavailable via these hooks. Each delivery runs Node and Git locally.

`pendingSessions` shows the latest unconfirmed segments by last event in the requested window, up to the same quota, with counts for each whole segment. A turn stop never confirms a task. After checking the outcome and waiting for tools to drain, run `node scripts/agent-feedback.mjs finish <session> success` in a terminal, substituting the local report ID and `success`, `failure` or `cancel`. This seals all outstanding observations for that session as one task. Use one independent task per segment; don't seal unrelated or partial work together. Later deliveries open a new segment. `show <task>` includes hook counts. Wall time spans first observation through confirmation, including idle time. Only confirmed tasks enter task statistics and candidate analysis.

## Set up a new Mac or move history

Clone the repository, select the Node version in `.nvmrc`, and run `corepack pnpm install --frozen-lockfile` at the repository root. Git carries the scripts, hooks and skill, **not** the local database or opt-in. To start fresh, skip the backup and restore steps and follow [Copilot workspace hooks](#copilot-workspace-hooks).

To keep history, use the same script revision on both machines. Close Copilot sessions and stop other producers across all linked worktrees. Run each block from the repository root with `sqlite3` installed. Stop on any error. These steps apply to `project.sqlite` only.

1. On the old Mac, disable collection before taking a consistent snapshot. Use a new, private backup directory outside the checkout:

   ```sh
   (
     set -eu
     umask 077
     node scripts/agent-feedback.mjs disable
     db="$(git rev-parse --path-format=absolute --git-common-dir)/agent-feedback/project.sqlite"
     mkdir "$HOME/ae-transfer"
     cd "$HOME/ae-transfer"
     sqlite3 -readonly "$db" '.backup project.sqlite'
     test "$(sqlite3 -readonly project.sqlite 'PRAGMA integrity_check')" = ok
     shasum -a 256 project.sqlite
   )
   ```

2. Transfer only that snapshot privately to `$HOME/ae-transfer/project.sqlite` on the new Mac. Compare `shasum -a 256 "$HOME/ae-transfer/project.sqlite"` with the original before restoring. The snapshot includes decisions and pending observations. Never put it in Git or attach it to a PR.
3. On the new Mac, **before enabling collection**, restore into a fresh clone. `mkdir` deliberately stops if the destination already exists; do not overwrite or combine databases.

   ```sh
   (
     set -eu
     umask 077
     src="$HOME/ae-transfer/project.sqlite"
     dest="$(git rev-parse --path-format=absolute --git-common-dir)/agent-feedback"
     test "$(sqlite3 -readonly "$src" 'PRAGMA integrity_check')" = ok
     test "$(sqlite3 -readonly "$src" 'SELECT enabled FROM settings')" = 0
     mkdir "$dest"
     cp "$src" "$dest/project.sqlite"
     chmod 600 "$dest/project.sqlite"
     cmp "$src" "$dest/project.sqlite"
     node scripts/agent-feedback.mjs report 1 "$(node -p 'Date.now()')" 10
   )
   ```

4. Verify the report locally, then run `node scripts/agent-feedback.mjs enable-hooks` and repeat the new-chat check above. Leave the old clone disabled. Keep the source until verification succeeds, then remove the temporary transfer copies privately. [Disable and purge](#stop-and-remove) affect only the selected clone, not backups.

## Opt in and manage a task

```sh
node scripts/agent-feedback.mjs enable
task=$(node -p "require('node:crypto').randomBytes(16).toString('hex')")
emit() {
  printf '{"kind":"%s","at":%s,"sha":"%s"}\n' "$1" "$(node -p 'Date.now()')" "$(git rev-parse HEAD)" |
    node scripts/agent-feedback.mjs record "$task"
}
emit start
# Supply this same task ID to the selected producer. Pause or resume explicitly.
emit pause
emit resume
# Only after the task owner verifies the outcome:
emit success
node scripts/agent-feedback.mjs show "$task"
```

Generate one opaque ID per independent task; reuse it across sessions, retries and workers. Do not use a user name, prompt or ticket. Use `interrupt` instead of `pause` for interrupted work, `resume` before continuing, `failure` for a failed task and `cancel` for abandonment. Commands consume one JSON event via stdin, UTC epoch milliseconds, unique lifecycle timestamps. Reuse the same timestamp and ID on delivery retries. A crash without an event remains open; send the actual interruption time on recovery. No terminal event is inferred from idle, turn end, shutdown, test exit or PR status.

An immediate SQLite transaction replays each task in event time and replaces one fact row automatically, including late evidence on success or failure. `incomplete` requires missing lifecycle records; contradictory boundaries fail. An unpaired span yields null durations until repaired. Only events inside the lifecycle are valid. Check exit codes and stderr; on contention retry the identical event. Avoid piping raw input into loggers.

## Live Copilot SDK adapter

In an **existing**, explicitly managed local Node SDK client, attach to its live session before sending work. No changes to VS Code settings or repository hooks. Use the SDK's [typed session events](https://github.com/github/copilot-sdk/blob/main/nodejs/src/generated/session-events.ts), not CLI hook payloads or stored session files. The host supplies `session`, `task` and absolute `worktree`. Keep this subscription scoped to one task. Synchronous delivery trades one local subprocess per event for immediate error visibility. Monitor stderr for failed writes. Unsubscribe in the host's cleanup path.

```js
import { attachCopilot } from './scripts/agent-feedback.mjs';

const unsubscribe = attachCopilot(session, worktree, task);
try {
  await runManagedWork(); // Your existing work, including draining child producers.
} finally {
  unsubscribe();
}
```

The adapter projects `assistant.usage`, `tool.execution_start` and `tool.execution_complete` before sending data to the local child. For individual live envelopes, `copilot <task>` accepts JSON on stdin. Use ISO timestamps. Usage identity is `apiCallId` when present, otherwise event ID; use identical keys and timestamps across adapters. Tool spans use the tool call ID. Do not combine overlapping feeds without a shared identity. Unsupported events fail; versions without usage events cannot supply token metrics. Never sum cache reads/writes into input or equate counters to billing. Missing fields and explicitly unreported cache details remain null, including partial totals. Counts cover observed requests only. This is not automatic access to VS Code's internal session.

## Other normalized input

`record <task>` accepts these additional fields alongside `kind` and `at`. Producer IDs are hashed before storage. Unknown fields are discarded. Do not send prompts, paths, tool arguments/results, credentials or logs.

- `begin` / `end`: shared `id`, boolean `failed` on end. `wait` / `continue`: shared independent wait `id`. Durations show tool union, explicit wait union, combined union and wait outside tools in milliseconds. Paused time is separate; wall time minus tool time is not human waiting.
- `usage`: `id`, optional nonnegative integer `inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `durationMs` (SDK `duration`). `modelMs` sums observed API durations, not wall time.
- `friction`: `id`, `reason` one of `retry`, `routing`, `approval`, `selection`. Record observed work only.
- `ci`: one completed job per numeric `run`, `attempt`, `job`, full `head` SHA, optional actual `checkout` SHA, `draft` at dispatch (boolean or null), boolean `gate` for `ci-gate`, `conclusion` (`success`, `failure`, `cancelled`, `skipped`, `timed_out`, `unknown`). Use run metadata and completed jobs, not latest PR status. A Draft gate failure is a policy block; other failed jobs still count. Ready gate blocks do not double-count underlying failures. Never infer retries from SHA or cancellations. Partial job coverage cannot prove success.

## Manual feedback

For CI timing set `at` to job completion, with optional `queuedAt` and `startedAt` (epoch milliseconds for this job, not the workflow). Missing endpoints yield null queue or execution time. Never add parallel jobs to wall time. Report `totals` sum non-cancelled task costs, not the union of overlapping tasks; missing measurements leave the affected total unknown. `requests` counts observed usage events only.

Use [one skill](../.agents/skills/engineering-feedback/SKILL.md) for both intents. The following are separate invocations, not an automatic pipeline:

```sh
until=$(node -p 'Date.now()')
from=$((until - 7 * 86400000))
node scripts/agent-feedback.mjs report "$from" "$until" 30
# Only after explicit selection, with the returned fingerprint:
node scripts/agent-feedback.mjs decide OPT-001 "$fingerprint" approved "$from" "$until" 30
node scripts/agent-feedback.mjs restore OPT-001
```

Read-only `report` takes `[from, until)` by terminal time, latest 1–100 tasks (including cancellations), ties by task ID. At least two independent non-cancelled tasks must share a signal. Order by affected tasks, affected failures, then permanent signal ID. Empty candidates means no recommendation. Check successes without each signal and use `show` to verify current relevance. `decide` records `approved`, `deferred`, `rejected` or `resolved` against the sampled evidence. `restore` is read-only and requires an exact approved fingerprint. Approval records selection, not permission to run commands or publish.

## Stop and remove

Unsubscribe producers. `node scripts/agent-feedback.mjs disable` blocks ingestion across the clone; reports remain available. Then `node scripts/agent-feedback.mjs purge` clears observations, facts, events and decisions, leaving disabled schema only. Data lives under the Git common directory in `agent-feedback/project.sqlite` (owner-only directory and file; POSIX local disk). Removing a linked worktree does not remove the shared database. Previous per-worktree `v1.sqlite` stores are not imported, enabled or erased; manage those with the previous CLI. No automatic retention, remote sync or guaranteed erasure from backups. Administrative commands, access by the same OS account and compromised checkouts are outside the isolation boundary.
