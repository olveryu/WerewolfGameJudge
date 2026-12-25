# Outbox Failure and Recovery

## Concurrent delivery

- A seat move or rejoin reuses the outstanding participant-join effect for that user, preserving its original timestamp and retry state. Other business-key conflicts still fail.
- Directory I/O and command ID generation precede the runtime transaction. A scheduled settlement checks its game's pinned arming against the same row used for the decision inside that transaction. A superseded alarm creates no receipt. An unrelated room revision does not invalidate an arming.
- A pending deletion charges only the observed directory owner and retry generation. On a missed conditional write, a completed deletion is done, a superseding deletion remains pending, and an unchanged row is a bookkeeping error. Database failures retain both causes.
- Scheduled `reconciled` counts completed creations and deletions, including a deletion already finished by another executor. A superseded attempt contributes zero and does not charge or alert on behalf of its successor. A current deletion blocked by pending effects still records the failure and fails the maintenance pass.

## Terminal Delivery

- Normal delivery is limited to seven attempts. Claims persist a watchdog alarm before execution.
- An interrupted seventh attempt remains pending and is leased for terminalization, not executed an eighth time.
- The game module supplies a pure internal failure command. FibKing selection enters `preparationFailed` only while the same round is still preparing. Superseded rounds require no state transition.
- The runtime derives the failure command from the latest room row inside one DO transaction. The command, receipt, failed outbox row and pending replay update share it without nesting. Broadcast follows commit. A terminalization error rolls back the domain transition and receipt; the watchdog keeps recovery scheduled.
- Failed rows retain the original effect identity and payload. Werewolf settlement failure does not change the completed game's domain state.

## Administrative Settlement Replay

The existing `X-Admin-Token` credential protects both endpoints. Never include it in source code, URLs, or incident logs.

`POST /admin/effect-replays` accepts:

```json
{
  "roomCode": "1234",
  "roomId": "<immutable DO identifier>",
  "creationId": "<room creation identifier>",
  "id": "<new UUID for this recovery request>",
  "effectId": "<original failed effect identifier>",
  "reason": "<incident reference and repaired dependency>"
}
```

For a new replay request the original row must be failed, game-scoped and owned by the room's game. The Worker validates the effect payload and applies the module's `canReplayFailedEffect` policy. The shared module builder defaults to allowing valid game effects, not just Werewolf settlement. FibKing and Undercover override this to allow only `fibking.game.completed` and `undercover.game.completed` respectively. Their preparation failures and all platform effects are excluded.

The operation atomically records the request and original failed row in `effect_replays`, resets the original row to pending, and installs an alarm. It does not accept a replacement payload or allocate a new effect ID. HTTP 202 acknowledges durable acceptance, not completion.

Retry uncertain HTTP delivery with the same UUID, effect ID, and reason. Reusing the UUID with different parameters fails. A completed request remains a replay of its original acceptance; another execution requires a new UUID and an effect that is failed again.

`POST /admin/effect-replays/read` accepts `roomCode`, `roomId`, `creationId`, and `id`. The response contains the audit entry or `null`. Status progresses from `pending` to `succeeded` or `failed`, including completion time and terminal error. A successful replay removes the outbox row but preserves its audit entry.

Settlement continues to use its original deterministic reward seed, participant fingerprint, D1 result ledger, roster command ID, and user-event IDs. Recovery returns previously committed rewards instead of awarding twice. Existing eligibility rules are unchanged.

## Retention and Operations

- The room storage schema includes the effect replay audit table alongside room state, receipts, and outbox rows.
- `requested_by` is `admin-token`, the shared authenticated principal. The reason identifies the operator or incident by convention; it is not independently authenticated personal identity.
- Audits live in the room DO and are deleted with explicitly deleted/expired room storage. Export required incident records before room expiry. This is not a permanent cross-room audit service.
- Fix the failing dependency before replay. Do not edit payloads, mint replacement effect IDs, or manually credit balances to work around the ledger.
- Existing already-failed FibKing rows are not automatically resurrected. The terminalization fix applies to pending delivery and subsequent failures.

## Verification

Real DO tests cover final-attempt interruption, failure before the game handler, terminal write rollback, durable watchdog recovery, incompatible schema discard, administrator authorization, and replay acceptance through audited completion. Settlement tests verify exact replay, participant mismatch rejection, concurrency, and corrupt-ledger rejection.

### Incompatible room cutover

For unmarked, same-schema rooms the original outbox drains against the immutable initialization
and directory identity, without decoding old state. Settlement, stats, MVP, rewards, inbox events,
word records, participation and game starts keep their payload checks and idempotency keys.
Room-only timers, deals, reveals and roster writes expire. The old Werewolf timer is identified by
its matching stored and payload type before applying the new timer schema. Drawbluff discard checks
the key and creation scope but leaves deletion to the bucket lifecycle. Unknown effects fail visibly.
Retries and game replay permissions are unchanged; terminal failures do not issue old room commands.
Only matching game-scoped room actions expire, including failed or interrupted deliveries. Retain
replay audits; an unfinished replay for an expired action is marked failed, not successful.
Remaining rows, including external and unknown failures, block deletion. Investigate non-replayable
failures operationally rather than resetting the room or synthesizing a receipt.
