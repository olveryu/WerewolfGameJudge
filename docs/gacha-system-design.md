# Card Pack System Design

> Card packs (送卡包) replace the ticket gacha and its capsule machine. For interrupted opens,
> exchanges and retries see [operation recovery](gacha-operation-recovery.md). Historical
> migrations and frozen ledger columns in §3 preserve the ticket-era data.

---

## Table of Contents

1. [Overview](#1-overview)
2. [Earning Packs](#2-earning-packs)
3. [Data Model](#3-data-model)
4. [Opening a Pack](#4-opening-a-pack)
5. [Rarity Distribution and Shards](#5-rarity-distribution-and-shards)
6. [Server API](#6-server-api)
7. [Client](#7-client)
8. [Edge Cases and Risks](#8-edge-cases-and-risks)
9. [Economy Estimate](#9-economy-estimate)

---

## 1. Overview

Every finished game, the daily login, a level-up and a few other moments give the player **card
packs**. A pack holds `PACK_SIZE` = 5 cards; opening one is one server request that rolls the five
cards, grants the new items, converts duplicates into shards and returns the result. The client
only tears the pack open and shows what the server dealt.

| Constraint           | Description                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Server authoritative | Rolling, the pack floor, balances and grants execute on the Worker; the client submits "open one pack" and renders. |
| Engine purity        | `@game-judge/game-engine` holds the pure functions (`rollRarity`, `selectReward`, `openPack`); no IO.               |
| One pack per request | Each pack has its own idempotency key and transaction; a dropped connection loses at most one pack's animation.     |
| Trust model          | Face-to-face party game: no extra anti-cheat, but the server validates every balance.                               |

---

## 2. Earning Packs

**File**: `packages/game-engine/src/product/rewards/earnings.ts`

| Source                                       | Packs                                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Every finished game (all games)              | 1 normal (`GAME_COMPLETION_REWARDS[*].packsEarned`, werewolf `WEREWOLF_GAME_NORMAL_PACKS`) |
| Daily login (`POST /api/gacha/daily-reward`) | 1 normal (`DAILY_LOGIN_NORMAL_PACKS`), no golden                                           |
| Level-up                                     | 1 golden per level (`LEVEL_UP_GOLDEN_PACKS`)                                               |
| Reaching a game's daily completion target    | 1 golden (`DAILY_COMPLETION_GOLDEN_PACKS`)                                                 |
| Werewolf MVP                                 | `getMvpGoldenPacks`: none below 6 humans, 1 golden for 6–9, 2 for ≥10                      |
| New account                                  | 1 normal + 1 golden (`WELCOME_PACKS`)                                                      |

Game settlement (`settleGameResults.ts` for werewolf, `settleGameRewards.ts` for the other games)
updates XP and pack balances only and records `normal_packs_earned` / `golden_packs_earned` in its
ledger; it never selects items. The settlement user event (`SETTLE_RESULT`, durable user inbox)
carries `normalPacksEarned` / `goldenPacksEarned`; the client's toast reads those counts.

---

## 3. Data Model

Migration `0099_gacha_packs.sql`:

- `user_stats.normal_draws` / `golden_draws` become `normal_packs` / `golden_packs`; existing
  ticket balances convert **5 tickets → 1 pack, rounded up** (`(n + 4) / 5`). No compensation pack.
- `user_stats.normal_pity` / `golden_pity` are dropped: the floor is decided inside each pack.
- `game_settlement_results` and `product_game_reward_results` gain `normal_packs_earned` /
  `golden_packs_earned`. Their `*_draws_earned` columns are frozen ticket-era history; new rows
  write 0 there. "How many packs a row granted" is one expression, `PACKS_FROM_RESULT_SQL`
  (`settlementLedger.ts`): `*_packs_earned + (*_draws_earned + 4) / 5`. Applying a row to the
  balance and replaying it to the player both read it, so a ticket-era row applied or replayed
  after the switch reports the packs it actually added.
- `admin_reward_grants.unit` tells ticket-era grants (`'draw'`) from pack grants (`'pack'`).
- `user_event_inbox`: unacknowledged `SETTLE_RESULT` events (the inbox's only event type) are
  upgraded in one step from `normalDrawsEarned` / `goldenDrawsEarned` to `normalPacksEarned` /
  `goldenPacksEarned` at the same `(n + 4) / 5` rate. The keys keep their place, so the stored
  payload is byte-identical to what a replayed publish of that event writes now; the client
  decodes only the pack shape.

The migration rewrites every `user_stats` row, so it deploys in a fresh daily D1 quota window.

Migration `0104_gacha_single_row_writes.sql`:

- `user_stats.last_gacha_mutation` (JSON `{ key, operation, requestJson, response }`, schema in
  `features/gacha/lastMutation.ts`) remembers the account's latest open or exchange so a resent
  request replays it. It is seeded from each user's latest applied ledger row before the old tables
  are dropped.
- `draw_history` (one row per card) and `idempotency_keys` (one row per mutation) are dropped: an
  open or exchange now writes only the `user_stats` row (measured 1 written row; a replay writes
  none — `gachaWriteBudget.test.ts`).

`user_stats.version` is the optimistic-concurrency version every gacha mutation checks.
`last_login_reward_at` holds the daily claim in canonical UTC (`0016`, normalized by `0040`).

---

## 4. Opening a Pack

**File**: `packages/game-engine/src/product/rewards/gacha.ts`

Per-card rates (%), scheme one:

| Pack   | Mythic | Legendary | Epic | Rare | Common |
| ------ | ------ | --------- | ---- | ---- | ------ |
| Normal | 0.06   | 0.8       | 1.4  | 6    | 91.74  |
| Golden | 0.3    | 3         | 4.5  | 15   | 77.2   |

**Pack floor** (`PACK_FLOOR`): a normal pack holds at least one rare or better, a golden pack at
least one epic or better. `openPack(packType, unlockedIds, rng)` rolls the five cards in order;
when the first four all fall below the floor, the fifth is raised to the floor and marked
`isPityTriggered`. A natural high roll is never marked. There is no counter across packs.

Within a pack, an item dealt earlier counts as owned for the later cards, so the same item twice in
one pack is a duplicate the second time.

The rates and floor are pinned by `packages/game-engine/src/product/rewards/__tests__/openPack.test.ts`.

---

## 5. Rarity Distribution and Shards

**File**: `packages/game-engine/src/product/rewards/catalog.ts`

- Six item types: avatar, frame, seat flair, name style, role-reveal effect, seat animation.
- `REWARD_POOL` has 1106 drawable items: mythic 84, legendary 49, epic 222, rare 250, common 501.
- `selectReward(rarity, unlockedIds, rng)` samples the whole pool of the rolled rarity. There is no
  duplicate protection: an owned item may come again and turns into `SHARD_VALUES[rarity]` shards
  (common 5, rare 15, epic 50, legendary 200, mythic 600) instead of a second unlock.
- Shards buy a chosen item through `POST /api/gacha/exchange` at `SHARD_COSTS` (common 30, rare 90,
  epic 300, legendary 1200, mythic 3600).
- Every rarity pool is validated at module load; an empty pool fails fast.

Economy estimates for the approved scheme (weekly cards, odds per werewolf game, collection time)
are in the PR that introduced packs; they come from a simulation with an assumed player profile.

---

## 6. Server API

**File**: `packages/api-worker/src/features/gacha/routes.ts` (mounted under `/api`)

### `GET /api/gacha/status`

Without `sync=1`, return exactly `{ normalPacks, goldenPacks, shards, unlockedCount }`
(`parseGachaStatus`). The fixed `/api/gacha/status?sync=1` URL returns `{ status, waitMs }`:
the same four counters and the server's remaining daily cooldown in milliseconds. Always read
the current counters because background grants need not advance the OCC version. Keep balance
values out of the URL so cross-origin requests can reuse the same preflight.

Old Workers ignore the query and return the original counters. With a positive `waitMs`, the
client skips the claim and rechecks status at expiry in the foreground. Hidden time counts
toward the wait from the last status update; an overdue check waits for resume. A response
arriving while hidden cannot trigger a claim. Only POST can grant a reward. The status
query keeps its 60-second freshness window and explicit invalidation after settlement or mutation.

### `POST /api/gacha/open`

Body `{ packType: 'normal' | 'golden', idempotencyKey }`. Opens exactly one pack.

```
1. requireAuth → userId
2. Read user_stats with its version; no row → 400 NO_STATS
3. last_gacha_mutation has this key: same operation and parameters → replay its response;
   otherwise 409 CONFLICT
4. No pack of that type → 400 INSUFFICIENT_PACKS; else openPack() with the Worker's secureRng
5. One UPDATE of the row under the version predicate: decrement the balance, add new items and
   shards, store { key, request, response } in last_gacha_mutation, version + 1
6. 0 rows → re-read and decide again (MAX_GACHA_OCC_ATTEMPTS); exhausted → 409 CONFLICT
```

Response (`parseGachaOpenResponse`): `{ packId, packType, cards[5], totalShardsAwarded,
remaining: { normalPacks, goldenPacks } }`; each card is `{ rarity, rewardType, rewardId, isNew,
isDuplicate, isPityTriggered, shardsAwarded }`.

### `POST /api/gacha/daily-reward`

Strict empty body. Within 20 h of the last claim → `{ claimed: false, reason: 'cooldown' }`;
otherwise adds `DAILY_LOGIN_NORMAL_PACKS` normal packs and returns
`{ claimed: true, normalPacksAdded }`. The server owns the clock; the client asks once per session
(`useAutoClaimDailyReward`).

### `POST /api/gacha/exchange`

`{ rewardId, idempotencyKey }`; 400 INVALID_ITEM | NO_STATS | INSUFFICIENT_SHARDS | ALREADY_OWNED,
409 CONFLICT.

### Idempotency and concurrency

- One implementation for open and exchange: `runGachaMutation` (`features/gacha/gachaMutation.ts`).
  Only the account's latest key replays; the client starts a new key only after the previous one
  is confirmed (`GachaOperationStore.begin`), so one device's resends always hit it. A key that is
  no longer the latest (another device mutated in between) runs as a new operation: an open spends
  a pack the player owns and grants its cards; an exchange answers ALREADY_OWNED.
- Stored responses are parsed by the operation's engine contract before replay; a malformed
  column fails fast (500).
- Logs: `open success` / `exchange success` (userId, key, versionBefore, previousKey, rewards),
  `gacha replay hit`, `gacha key conflict`, `gacha occ retry`, `gacha occ exhausted`.

---

## 7. Client

### 7.1 The page (`packages/web/src/routes/gacha/GachaPage.tsx`)

Direction A of the approved sample sheet, in the app theme:

- Header 「卡包」 with 装扮 and 收藏; the shared segmented `TabList` 「普通卡包 n / 黄金卡包 n」.
- `PackStack` (`features/gacha/pack/PackStack.tsx`): the front pack is the same bag the opening
  tears (`PackBag`), in the same look, up to two more fanned behind it, and ×n on its corner. A
  pool with no packs shows its empty state in the same place. The page holds each pool's front
  pack look (`useStackLook`) and keeps it warmed while the pool holds packs. The front pack opens
  in that look; only once its open request is confirmed does the stack draw the next pack a fresh
  look, so a failed open leaves the stack as it was. Only the role portrait varies: the normal
  sleeve is bamboo green with a vermilion moon, the golden sleeve charcoal with a gold moon.
  The tear strip uses the same paper. The spread and summary use wheat, celadon, aubergine,
  vermilion and black-gold stock in ascending rarity order. Paper never recolours the reward;
  each full card also prints the rarity and its new or duplicate result.
- Keys in one row, same component and size: 「开 1 包」 (primary) and, with two or more packs,
  「连开 n 包」 (secondary).
- The shard row (→ `/shard-exchange`), the source line 「每局 +1 包 · 每日登录 +1 包 · 升级 +1
  黄金包」 and 「概率公示」.
- After a run is taken, 「查看刚才的卡包」 shows it again.

### 7.2 A run of packs (`routes/gacha/usePackChain.ts`)

A run is `planned` packs of one type (1 or n). The view is `idle | pack | summary | review |
dismissed`; every transition reads the latest view and fails fast when it does not apply. Each pack
is its own `useOpenPackMutation` request; a failed request ends the run with the packs already
opened. Rewards never depend on an animation callback. A run fixes each pack's look when it starts
(`looks`): the first is the opened front pack's, the rest are drawn fresh, and the opening warms the
next pack's portrait while one is on screen.

### 7.3 The opening (`features/gacha/pack/PackReveal.tsx`)

- The pack appears at once and is torn by a drag along its top, a tap, or Enter / Space; it waits
  torn until the server confirms, then deals the five cards. **Nothing skips the opening.**
- On the pine-ink stage each card has a visible layered paper edge, a vertical rarity seal and
  a separate pity mark when triggered. The name is printed above a rule; reward type and
  「新获得」 or the duplicate shard payout wrap below it. The summary uses the same card papers.
- Deal in a 2-1-2 layout, highest rarity last in the centre. Keep 「新获得」 and 「碎片合计」
  above the actions, outside the scrolling card area, including when reopening a pack.
- Landed keys: a single pack → 「收下」; packs remaining → 「下一包 · 剩 n」 and 「先收下，剩下的以后
  开」; the last pack of a run → 「查看汇总」. A run shows its dots and 「第 i / n 包」.
- Closing a confirmed pack ends the run; before confirmation the pack stays.
- Reduced motion: a tap fades the cards in, each pack of a run the same.
- Log: `pack opened` `{ packType, packId, chainIndex, chainSize, via: 'tear' | 'tap' | 'key', msToOpen }`.

### 7.4 The summary (`features/gacha/pack/PackSummary.tsx`)

Shown after a run of two or more packs (sample B3), with no entrance animation: title 「3 包 · 15
张」 and 「新获得 n 件 · 碎片 +N」; the best two cards enlarged; then one row per rarity, highest
first: name and count, up to five thumbnails then 「+n」, and 「新 n · ◆+N」. Keys 「收下」 (primary)
and 「去装扮」. Log on every run's end: `pack chain finished` `{ packType, opened, planned, newCount,
shards }` (taking the rest later reports `opened < planned`).

### 7.5 Rate disclosure (`routes/gacha/components/RateDisclosureModal.tsx`)

One note lists the pack size and a separate guaranteed rarity for each pack. A four-column
table compares both per-card rates and duplicate shards by rarity. The illustrated source list
pairs each condition with its pack type and quantity. Group games by daily target and name
exclusions. Show both welcome packs together and separate, non-additive MVP totals by starting human count. Pack sizes,
floors, rates and rewards come from the engine.

### 7.6 Pending operations

`GachaOperationStore` persists an unconfirmed `open` / `exchange` (and a ticket-era `draw`) under
its idempotency key; 「恢复待确认操作」 replays it. A replayed ticket-era draw shows in the summary;
a 410 settles the record, logs it and tells the player 「上次的抽奖没有完成，券已经换成卡包」.

### 7.7 Badges and queries

`PackBadge` shows the unopened total `normalPacks + goldenPacks` (none at 0). A successful open,
exchange or daily claim invalidates the gacha status and user stats queries.

---

## 8. Edge Cases and Risks

| Case                                           | Handling                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Connection drops mid-run                       | The confirmed packs are kept; the pending one replays from 「恢复待确认操作」 under the same key. |
| 「连开 n 包」 while another device opened some | The server answers INSUFFICIENT_PACKS for the missing pack; the run ends with what was opened.    |
| Old-shape account inbox events (ticket counts) | Upgraded to pack counts by `0099` before the new client reads them; the codec stays strict.       |
| Migration on a large `user_stats`              | Deploy in a fresh daily D1 quota window, worker before or with web.                               |
| Collection pace                                | Rates were lowered against the doubled card supply; see §9.                                       |

## 9. Economy Estimate

A simulation (200 players, an assumed weekly profile of 6 werewolf, 2 Avalon and 5 undercover games
and 5 login days) replays the ticket era with its cross-request pity and the packs with
`openPack`'s in-pack floor:

| Per week               | Tickets (before) | Packs (these rates) |
| ---------------------- | ---------------- | ------------------- |
| Cards (of them golden) | 69 (33)          | 136 (46)            |
| Epic                   | 8.1              | 9.5                 |
| Legendary              | 2.03             | 2.12                |
| Mythic                 | 0.18             | 0.19                |
| Shards                 | 786              | 1,293               |
| Full collection        | 69 weeks         | 54 weeks (median)   |

Legendary and mythic output stays level with the ticket era; the faster full collection comes from
duplicate shards, which keep their values by design.
