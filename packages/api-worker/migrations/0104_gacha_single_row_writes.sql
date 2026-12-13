-- Opening a pack and exchanging shards now write only the user's user_stats row.
--
-- 1. user_stats.last_gacha_mutation holds the latest open/exchange as JSON
--    ({ key, operation, requestJson, response }); resending that key replays the response.
--    Parsed and validated by packages/api-worker/src/features/gacha/lastMutation.ts.
-- 2. It is seeded from each user's latest applied idempotency_keys row, so an operation committed
--    before this deploy whose response was lost still replays when its page resends the key.
--    Ticket-era rows ('draw') and rows without request evidence (request_json NULL) never replayed
--    on the pack routes and are not carried over.
-- 3. draw_history (one row per card) and idempotency_keys (one row per mutation) are no longer read
--    or written. No table references either one and no foreign key is deferred, so dropping them
--    runs no implicit deletes.
--
-- One-time write estimate (production row counts on 2026-12-12: idempotency_keys 1,034 rows,
-- draw_history 70,276, user_stats 13,339): the seed updates at most one user_stats row per user
-- with an applied pack/exchange row (<= 1,034; user_stats has no index on the new column) and
-- reads the ledger once through a window function (no user_id index; a correlated subquery would
-- rescan it per user), ADD COLUMN changes only the schema, and DROP TABLE frees pages. Measured on local workerd D1
-- (Wrangler 4.160.1): ADD COLUMN 1 row written, each DROP 0 rows written regardless of table size.
-- Local measurements do not establish production billing; it is verified after deploy.

ALTER TABLE user_stats ADD COLUMN last_gacha_mutation TEXT;

UPDATE user_stats
SET last_gacha_mutation = latest.mutation
FROM (
  SELECT
    user_id,
    json_object(
      'key', key,
      'operation', operation,
      'requestJson', request_json,
      'response', json(response)
    ) AS mutation,
    ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at DESC, rowid DESC) AS recency
  FROM idempotency_keys
  WHERE is_applied = 1
    AND operation IN ('open', 'exchange')
    AND request_json IS NOT NULL
) AS latest
WHERE latest.user_id = user_stats.user_id
  AND latest.recency = 1;

DROP TABLE idempotency_keys;
DROP TABLE draw_history;
