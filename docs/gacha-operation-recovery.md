# Gacha Operation Recovery

Open and exchange requests persist their account, UUID, parameters and creation time before HTTP
(`GachaOperationStore`, local storage key `@gacha_operation_v2:<userId>`). Each account has one
unresolved local operation. Unknown delivery cannot replace it with a new UUID or different
parameters. An in-flight account lock rejects overlapping sends.

The recovery action on both product screens resends the original operation independently of current
pack balance or ownership filters. A confirmed response or recognized business rejection clears
the pending record. Network/protocol failure retains it. Authentication changes reject delivery
and preserve the originating account's record. `runGachaOperation` never resends on its own; the
HTTP client retries a fetch-level failure with the same UUID.

## Server Replay

The server remembers only each account's latest mutation, in `user_stats.last_gacha_mutation`
(`{ key, operation, requestJson, response }`). Resending that UUID with the same operation and
parameters replays the stored response; the same UUID with other parameters is 409 CONFLICT.
A device starts a new UUID only after its previous operation is confirmed, so every resend from
one device carries the latest UUID.

| Case                                                       | Result                                                                                                                            |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Resend after a lost response (same device)                 | Replays the committed result; nothing is spent twice.                                                                             |
| Original request still running when the resend arrives     | Both read one version; one update wins, the other re-reads, finds its UUID and replays.                                           |
| Another device mutated in between, then the old UUID comes | It is no longer the latest and runs as a new operation: an open spends a pack the player owns; an exchange answers ALREADY_OWNED. |
| Local storage cleared                                      | The pending record is gone and is never resent; the result is already in the collection.                                          |

Two tabs of one browser share the storage key: the second tab reuses the first tab's pending UUID
or is told to resume it. Two UUIDs still meet the other-device case when two `begin` calls race
before either writes, or when one tab's resend of a confirmed UUID arrives after the other tab's
next operation.

## Retention Boundary

Automatic resume stops 24 hours after local operation creation (`GACHA_AUTO_RESUME_WINDOW_MS`). The
server's replay record does not expire; the window bounds the experience. The expiry dialog
displays the operation ID and offers retaining it for investigation or explicitly ending the wait
after checking balances and collection. Ending the wait is not a successful transaction
acknowledgement and does not resend the old request. A later open is a new user intent.

## Verification

- Client tests cover persistence across reconstruction, parameter conflicts, expiry, unknown delivery,
  overlapping requests, account changes and explicit business rejection.
- Worker runtime tests cover same-key replay for open and exchange, changed parameters, an older
  key resent after a newer one, owner isolation, malformed stored mutations, merge retention and
  the one-row write budget. `gachaMutationConcurrency.test.ts` injects writes between the read and
  the conditional update: a versioned write (retry, one pack spent), repeated losses (exhausted),
  the same key's twin committing first (replay) and the unversioned welcome bonus (kept).
