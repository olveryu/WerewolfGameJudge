-- Werewolf camp statistics and room game starts each keep one stored copy.
--
-- 1. Werewolf public camp statistics read game_settlement_results directly (one row per settled
--    human player, ISO 8601 settled_at, indexed by (user_id, settled_at)). camp_settlements copied
--    every one of those rows, and werewolf_user_camp_stats plus a five-minute cron re-counted them.
--    Both are dropped. camp_settlements rows older than game_settlement_results (no matching
--    effect_id/user_id) are frozen per user into werewolf_legacy_camp_counts, which is never
--    written again. Read by packages/api-worker/src/games/werewolf/publicUserStats.ts.
-- 2. room_game_starts is keyed by (room_id, started_revision): a redelivered or reordered
--    platform.room.gameStarted effect hits the primary key and writes nothing. The effect_id key,
--    the started_at index and the rooms.games_started / rooms.last_started_at cache are removed;
--    the admin room list counts the ledger instead. No table references room_game_starts, so its
--    rebuild touches no foreign-key descendant. Neither rooms column is indexed, constrained or
--    referenced by a trigger.
--
-- No dropped table is a foreign-key parent and no foreign key is deferred, so DROP TABLE runs no
-- implicit deletes. One-time write estimate: werewolf_legacy_camp_counts one row per legacy user
-- (WITHOUT ROWID, primary key only), room_game_starts one row per copied start (WITHOUT ROWID,
-- primary key only); the rehearsal on a production copy records the measured counts. Local
-- measurements do not establish production billing; it is verified after deploy.

CREATE TABLE werewolf_legacy_camp_counts (
  user_id TEXT NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  wolf_count INTEGER NOT NULL CHECK (wolf_count >= 0),
  god_count INTEGER NOT NULL CHECK (god_count >= 0),
  villager_count INTEGER NOT NULL CHECK (villager_count >= 0),
  third_count INTEGER NOT NULL CHECK (third_count >= 0)
) WITHOUT ROWID;

INSERT INTO werewolf_legacy_camp_counts (user_id, wolf_count, god_count, villager_count, third_count)
SELECT
  c.user_id,
  SUM(c.camp = 'wolf'),
  SUM(c.camp = 'god'),
  SUM(c.camp = 'villager'),
  SUM(c.camp = 'third')
FROM camp_settlements AS c
WHERE NOT EXISTS (
  SELECT 1 FROM game_settlement_results AS g
  WHERE g.effect_id = c.settle_key AND g.user_id = c.user_id
)
GROUP BY c.user_id;

DROP TABLE camp_settlements;
DROP TABLE werewolf_user_camp_stats;

CREATE TABLE room_game_starts_next (
  room_id TEXT NOT NULL REFERENCES "rooms"(id) ON DELETE CASCADE,
  started_revision INTEGER NOT NULL CHECK (started_revision > 0),
  started_at TEXT NOT NULL,
  PRIMARY KEY (room_id, started_revision)
) WITHOUT ROWID;

INSERT INTO room_game_starts_next (room_id, started_revision, started_at)
SELECT room_id, started_revision, started_at FROM room_game_starts;

DROP TABLE room_game_starts;
ALTER TABLE room_game_starts_next RENAME TO room_game_starts;

ALTER TABLE rooms DROP COLUMN games_started;
ALTER TABLE rooms DROP COLUMN last_started_at;
