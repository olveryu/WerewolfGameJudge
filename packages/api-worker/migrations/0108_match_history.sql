-- Existing registered accounts predate history. Only in-place guest upgrades need a boundary.
ALTER TABLE users ADD COLUMN guest_until_ms INTEGER;

-- New completions only. Room expiry must not cascade into history.
CREATE TABLE game_matches (
  id INTEGER PRIMARY KEY,
  effect_id TEXT NOT NULL UNIQUE,
  fingerprint BLOB NOT NULL,
  game_type TEXT NOT NULL REFERENCES game_types(id),
  room_code TEXT NOT NULL,
  player_count INTEGER NOT NULL CHECK (player_count > 0),
  completed_at INTEGER NOT NULL,
  visible_at INTEGER NOT NULL CHECK (visible_at >= completed_at),
  practice INTEGER NOT NULL CHECK (practice IN (0, 1)),
  applied INTEGER NOT NULL DEFAULT 0 CHECK (applied IN (0, 1))
);

CREATE TRIGGER game_match_fingerprint_immutable
BEFORE UPDATE OF fingerprint ON game_matches
WHEN NEW.fingerprint <> OLD.fingerprint
BEGIN
  SELECT RAISE(ABORT, 'match settlement conflict: different payload for existing effect');
END;

CREATE TABLE game_match_players (
  match_id INTEGER NOT NULL REFERENCES game_matches(id),
  seat INTEGER NOT NULL CHECK (seat >= 0),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  game_type TEXT NOT NULL REFERENCES game_types(id),
  completed_at INTEGER NOT NULL,
  role_id TEXT,
  team TEXT,
  outcome TEXT CHECK (outcome IN ('win', 'loss', 'draw')),
  score INTEGER,
  details TEXT CHECK (details IS NULL OR json_valid(details)),
  previous_xp INTEGER,
  xp_earned INTEGER,
  new_xp INTEGER,
  previous_level INTEGER,
  new_level INTEGER,
  normal_packs_earned INTEGER,
  golden_packs_earned INTEGER,
  PRIMARY KEY (match_id, seat)
) WITHOUT ROWID;

-- Also serves the daily reward range scan; no second player index.
CREATE INDEX match_history ON game_match_players
  (user_id, game_type, completed_at DESC, match_id DESC) WHERE user_id IS NOT NULL;

-- Frozen room events can still reference a WeChat account after it was merged.
CREATE TABLE game_account_merges (
  source_id TEXT PRIMARY KEY,
  target_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_version INTEGER,
  target_version INTEGER,
  CHECK (source_id <> target_id)
) WITHOUT ROWID;

CREATE INDEX game_account_merge_target ON game_account_merges(target_id);

-- The merge uses an inventory snapshot. Never overwrite a concurrent settlement.
CREATE TRIGGER game_account_merge_snapshot
BEFORE INSERT ON game_account_merges
WHEN NEW.source_version IS NOT (SELECT version FROM user_stats WHERE user_id = NEW.source_id)
  OR NEW.target_version IS NOT (SELECT version FROM user_stats WHERE user_id = NEW.target_id)
BEGIN
  SELECT RAISE(ABORT, 'account merge conflict: growth changed');
END;
