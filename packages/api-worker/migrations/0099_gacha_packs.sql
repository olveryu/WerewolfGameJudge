-- Card packs replace draw tickets (送卡包 plan §2).
--
-- 1. user_stats: ticket balances become pack balances, 5 tickets → 1 pack rounded up
--    ((n + 4) / 5, integer division), renamed normal_packs / golden_packs. The cross-request pity
--    counters go: a pack's floor is decided inside the pack.
-- 2. Settlement ledgers record what was actually granted: new rows write packs into
--    normal_packs_earned / golden_packs_earned and 0 into the frozen *_draws_earned columns, which
--    keep the ticket-era history as it was.
-- 3. draw_history.pack_id groups the five cards of one pack (the open request's idempotency key);
--    NULL on ticket-era rows. pity_count now records the card's place in its pack (0–4).
-- 4. idempotency_keys accepts the 'open' operation (operation-list CHECK, rebuilt; no table
--    references idempotency_keys).
-- 5. admin_reward_grants.unit tells ticket-era grants ('draw') from pack grants ('pack').
-- 6. user_event_inbox: unacknowledged SETTLE_RESULT events (the only event type the inbox carries;
--    written by settleGameRewards and the werewolf settlement) move from ticket counts to pack
--    counts in one step, at the same (n + 4) / 5 rate. The keys keep their position (the ticket
--    keys were the payload's last two), so a retried publish of the same event still matches.

UPDATE user_stats
SET
  normal_draws = (normal_draws + 4) / 5,
  golden_draws = (golden_draws + 4) / 5
WHERE normal_draws > 0 OR golden_draws > 0;

ALTER TABLE user_stats RENAME COLUMN normal_draws TO normal_packs;
ALTER TABLE user_stats RENAME COLUMN golden_draws TO golden_packs;
ALTER TABLE user_stats DROP COLUMN normal_pity;
ALTER TABLE user_stats DROP COLUMN golden_pity;

ALTER TABLE game_settlement_results
  ADD COLUMN normal_packs_earned INTEGER NOT NULL DEFAULT 0 CHECK (normal_packs_earned >= 0);
ALTER TABLE game_settlement_results
  ADD COLUMN golden_packs_earned INTEGER NOT NULL DEFAULT 0 CHECK (golden_packs_earned >= 0);
ALTER TABLE product_game_reward_results
  ADD COLUMN normal_packs_earned INTEGER NOT NULL DEFAULT 0 CHECK (normal_packs_earned >= 0);
ALTER TABLE product_game_reward_results
  ADD COLUMN golden_packs_earned INTEGER NOT NULL DEFAULT 0 CHECK (golden_packs_earned >= 0);

ALTER TABLE draw_history ADD COLUMN pack_id TEXT;

ALTER TABLE admin_reward_grants
  ADD COLUMN unit TEXT NOT NULL DEFAULT 'draw' CHECK (unit IN ('draw', 'pack'));

ALTER TABLE idempotency_keys RENAME TO _idempotency_keys_before_packs;

CREATE TABLE idempotency_keys (
  key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claim_id TEXT NOT NULL CHECK (length(claim_id) > 0),
  operation TEXT NOT NULL CHECK (operation IN ('draw', 'exchange', 'open')),
  is_applied INTEGER NOT NULL CHECK (is_applied IN (0, 1)),
  response TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  request_json TEXT
);

INSERT INTO idempotency_keys (
  key, user_id, claim_id, operation, is_applied, response, created_at, request_json
)
SELECT key, user_id, claim_id, operation, is_applied, response, created_at, request_json
FROM _idempotency_keys_before_packs;

DROP TABLE _idempotency_keys_before_packs;

CREATE UNIQUE INDEX idx_idempotency_keys_claim_id ON idempotency_keys(claim_id);
CREATE INDEX idx_idempotency_keys_created_at ON idempotency_keys(created_at);

UPDATE user_event_inbox
SET payload_json = json_remove(
  json_set(
    payload_json,
    '$.normalPacksEarned', (json_extract(payload_json, '$.normalDrawsEarned') + 4) / 5,
    '$.goldenPacksEarned', (json_extract(payload_json, '$.goldenDrawsEarned') + 4) / 5
  ),
  '$.normalDrawsEarned',
  '$.goldenDrawsEarned'
)
WHERE event_type = 'SETTLE_RESULT'
  AND json_type(payload_json, '$.normalDrawsEarned') = 'integer'
  AND json_type(payload_json, '$.goldenDrawsEarned') = 'integer';
