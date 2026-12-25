---
name: parallel-orchestration
description: Coordinate substantial independent workstreams across repositories or domains, including 多任务并行、多个 Agent 协作、分组返工 and resuming handoffs. Use when separate contexts would help even if the user did not specify an agent count. Not for a small edit, one continuous investigation or a review that fits one read.
---

# Coordinate parallel work

First identify the requested outcome, latest constraints, permitted actions and stopping point.
Use the domain workflow for correctness and approval. This skill is not permission to delegate,
edit, publish or bypass a required review. Follow host limits on delegation and notifications.

## Decide whether to split

- Map dependencies and shared outputs before choosing agents. Split only substantial independent
  work that benefits from separate contexts. Keep small lookups, a single causal trace and
  tightly coupled edits together. Use parallel reads rather than agents for independent lookups.
- Example: independent failing CI jobs with different owners may run separately. If all fail
  during the same setup, diagnose that setup once. Do not assign one agent per failed job.
- If delegation is unavailable, prohibited or more expensive than doing the work directly,
  keep the same acceptance criteria and execute locally. Do not simulate agents or claim parallelism.

## Establish ownership

Use the existing domain ledger or session task store, not a second tracking file. Record only
what is needed to resume: current goal and revision, approvals, worktree, task IDs, prerequisites,
owner and agent ID, write boundaries, acceptance evidence, resource reservations and next action.
Distinguish ready, running, blocked, awaiting verification and accepted. Record real dependencies,
not list order. Keep secrets and private payloads out of handoffs.

1. Keep integration, decisions and user updates on the main thread. Reuse the active isolated
   workspace for follow-ups according to repository rules. Leave unrelated changes alone.
2. Give each shared file, generated output or mutable fixture one writer at a time. Settle shared
   contracts first. For a transfer, obtain confirmation that the previous writer has stopped,
   record the new owner and identify consumers requiring revalidation.
3. Send a bounded assignment: `ID/revision | outcome | allowed writes and exclusions | inputs
and blockers | acceptance checks | resource budget | evidence location | stop condition`.
   Include the latest user decisions. Do not authorize nested delegation or unrelated fixes.
4. Launch only ready work, using the fewest agents needed. Use background execution only with
   independent work to do. Do not duplicate delegated exploration on the main thread.

## Limit expensive work

Separate lightweight reading from builds, browser suites, servers and database work. Before
launching heavy jobs, check available memory, load, disk and competing work. Start conservatively;
increase concurrency only when measured headroom permits. Do not hard-code a machine-specific cap.
Reserve ports, local data and output paths per job. Count child workers, not just chats.

On sustained pressure, low disk, conflicts or repeated timeouts, stop new launches, reduce
concurrency and release owned resources. Never stop unrelated processes or delete original
evidence. Verify readiness after startup and shutdown before reassigning a slot.

## Communicate by exception

- Keep progress, intermediate failures, logs and detailed results in the worker's own response
  or evidence directory. Do not send routine Queue updates or repeat an automatic notification.
- If manual messages are supported and allowed, notify once for completion or a released slot
  that enables work, a blocker requiring a decision, or a material cross-task risk. Combine
  simultaneous events. Example: `B/r3 done; browser released; 12 checks passed; report in B.`
  For blockers, state the impacted tasks and precise decision needed. Pause affected writes.
- Use completion events where available. Read the relevant result once after notification.
  For side chats without events, retrieve handoffs at dependency boundaries, before reassignment
  and before final acceptance. Do not poll, promise timed wakeups or assume reading clears Queue.
  If waiting on an event is required, state what is pending and yield.
- Give the user concise milestone updates about outcomes, remaining work and decisions, not
  forwarded worker transcripts. Respect explicit requests for silence or a different cadence.

## Reconcile and close

On resume or changed instructions, reconcile the ledger with the latest user request, actual
workspace, live assignments and evidence revisions. Pause incompatible work, notify affected
owners and invalidate only dependent evidence. A late message cannot restore a superseded
decision. Do not start duplicate jobs because a transcript was compacted.

Treat completion as a handoff, not acceptance. After implementation, verify the combined result
against the requested outcome and shared boundaries using the domain's checks. Distinguish failed
from not run. If a check fails, send the same owner the expected result, observed evidence and
bounded repair when permitted. Recheck the affected paths and integrations; stop repeated attempts
without new evidence. Never weaken the check to obtain a pass.

Close only when every required outcome is accounted for, owned resources are released and
remaining blockers or deferred approvals are explicit. Report evidence and the next authorized
step. Do not infer permission to commit, push, merge or deploy from completion.
