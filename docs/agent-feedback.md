# Local engineering feedback

Developer tooling only. No background service, AI request, network, production binding, transcript reader or global configuration. Run in a trusted checkout with the pinned Node version. Use `node scripts/agent-feedback.mjs` (or `corepack pnpm run ae`) from that worktree.

## Copilot workspace hooks

Run `node scripts/agent-feedback.mjs enable-hooks` once per clone, not per worktree. This opts all linked worktrees into local collection; each needs the [workspace hooks](../.github/hooks/engineering-feedback.json) and script on its branch. Other clones have separate settings. `enable` selects managed input only. Do not count the same work via both sources.

Use the Copilot target in VS Code Agents, with the repository root as working directory. Check Workspace hooks in Customizations, start a **new** chat and request a harmless file read. In a terminal run the bounded `report` below. Verify a new `turns` entry with a start, tool success and turn stop; check task confirmation separately. Missing events are not evidence of successful work. Check workspace trust, organization policy, Node availability and hook diagnostics. No hooks change permissions or request another turn.

The [Copilot hook format](https://docs.github.com/en/copilot/reference/hooks-reference) supplies raw JSON to the local process. Only hashed session identity, event kind, timestamp and checkout SHA are persisted. Counts describe deliveries, not distinct calls: there is no reliable call ID for pairing or deduplication. No prompt, transcript, arguments, result text, errors or tool names are stored. Token usage and exact tool durations are unavailable via these hooks. Each delivery runs Node and Git locally.

## Task owner

This is the current Agent's lifecycle, **not** a user checklist or the manual analysis skill. Run in the host's local shell, not an unrelated terminal or an environment with a substituted session ID. Do not run during a request that forbids local writes. Never inspect real records to test tooling.

1. Before each independent task run `node scripts/agent-feedback.mjs begin`. `hooks:false` ends this procedure without opting in. Otherwise the host's `COPILOT_AGENT_SESSION_ID` must hash to an observed sessionStart in this clone. Keep the returned random task handle private across turns. No ID, mismatch, clock error or existing open task: report unconfirmed and stop collection steps. Never look up the latest session or assume a prior handle belongs to this task.
2. After draining work, as the last tool before replying, run `node scripts/agent-feedback.mjs outcome <task> <state>` with that handle. Explicitly choose `success` for delivered scope, `failure` for failed work or `cancel` for abandonment. Neither tests, PR nor stop chooses this. Use `waiting` for requested input or `blocked` for a dependency; report the blocker and keep the handle for continuation. To leave an indeterminate task behind use `unknown` (closed without confirmation). Never start a second task over an open one. An identical terminal retry is safe; a contradictory one fails. On missing handle, host mismatch or command failure disclose the gap, never claim recording succeeded.
3. This is instruction-driven, not a guaranteed host callback. Interruption, a skipped command or an unsupported host can leave only observations or an open unknown task. Human recovery only: after producers stop, verify the exact task and its complete scope locally. `node scripts/agent-feedback.mjs recover <task> <state>` explicitly substitutes for a missing host, requires a trailing stop except to abandon as unknown. If later unrelated work may be mixed in, use only `unknown`. Do not supply a session ID as a task.

For legacy unbound sessions, `pendingSessions` groups pending deliveries by session and last event. Only a stopped, never-sealed session has a recovery snapshot. After verifying one complete task and stopping producers, an operator can run `node scripts/agent-feedback.mjs finish <snapshot> <success|failure|cancel>` once. The old session-only syntax is rejected; any new delivery invalidates the snapshot. No unambiguous sample means leave it unconfirmed.

## Two scopes

- `turns` persists one interval per hashed session and distinct stop millisecond, `(previous, at]`, including observations before the first known stop. Equal-time stops count as deliveries, not proven distinct turns. `starts`, `successes`, `failures`, `stops` count deliveries; missing starts, stops, duplicates and clock skew can distort boundaries. A late stop splits an interval; late tools update the affected summary. No stop means no closed turn. No unique calls, duration, prompt boundaries, token costs or task result can be inferred. A turn may span tasks.
- Confirmed hook tasks freeze only deliveries already present strictly between begin and declaration timestamps (same local clock). `show` includes associated hook counts when present. Wall time includes idle time. Task evidence is a sample, not all costs: the closing tool's own post event, trailing stop, boundary ties and gaps outside tasks do not open or extend tasks. `outsideSample` counts unassigned deliveries for bound sessions in the window, including `late` inside frozen terminal intervals. Late evidence corrects turns, not a confirmed sample. Never add turn counts to task counts. `unconfirmed` lists unknown, waiting and blocked by last explicit update, including missed declarations. Each list uses the report window and quota independently (turns by stop time). Only confirmed successes and failures feed ranking; cancellation is separate.

Storage remains v1: the first enabled hook or task write installs additive tables, view, indexes and triggers and backfills stop counts transactionally. Read-only reports before that say `turnsAvailable:false`. Older writers can still insert observations; their purge removes derived rows too. Never run old session-wide finish alongside task-aware writers. To roll back, stop all producers, disable and snapshot as below, then revert scripts together. Old scripts cannot show or resolve segments; keep the additive schema, resume with matching scripts or restore a pre-upgrade snapshot into a fresh clone (later data will be absent). No automatic downgrade, global config, data upload or periodic job.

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
