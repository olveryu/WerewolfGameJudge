# Local engineering feedback

Developer tooling only. No background service, AI request, network, production binding, transcript reader or global configuration. Run in a trusted checkout with the pinned Node version. Use `node scripts/agent-feedback.mjs` (or `corepack pnpm run ae`) from that worktree. Only explicitly managed tasks are measured.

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

Unsubscribe producers. `node scripts/agent-feedback.mjs disable` blocks ingestion; reports remain available. Then `node scripts/agent-feedback.mjs purge` clears facts, events and decisions, leaving disabled schema only. Data lives under the worktree-specific Git directory in `agent-feedback/v1.sqlite` (owner-only directory and file; POSIX local disk). No shared project cache. Removing a linked worktree can remove its records. No automatic retention, remote sync or guaranteed erasure from backups. Administrative commands, access by the same OS account and compromised checkouts are outside the isolation boundary.
