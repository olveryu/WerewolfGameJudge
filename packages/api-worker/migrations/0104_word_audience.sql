-- Word audiences: a category can be marked adult, and every word draw reads only the audiences
-- the room allows (platform/wordSupply/wordDraw.ts). Decrypto also joins the shared draw.
--
-- 1. word_categories.is_adult (0/1, default 0). Only the admin API sets it (0100: categories are
--    data); this migration marks nothing, so every word keeps its current audience: general.
-- 2. word_draw_index is rebuilt keyed by (pool, is_adult): each pool has a general row (0) and an
--    adult row (1). The existing members move to the general row; every adult row starts empty.
--    The 14 triggers referencing word_draw_index are dropped first and recreated verbatim after
--    the rename (the rebuild rule); at that point every category is general, so behaviour is
--    unchanged. A verbatim trigger's "WHERE pool = '<pool>'" now updates both rows, so no word
--    table is written between this step and step 4 — nothing in this file does.
-- 3. Decrypto joins the shared draw as pool 'decrypto': decrypto_words gains a trigger-assigned
--    draw_ordinal (backfilled from rowid, as 0067 did for drawguess and 0103 for drawbluff), its
--    word_draw_ordinals row and both index rows. idx_decrypto_words_active only served the old
--    ORDER BY random() read and is dropped; draws read by draw_ordinal. drawbluff_words and
--    decrypto_words get the draw_ordinal_immutable guard drawguess_words and
--    undercover_word_pairs carry since 0096.
-- 4. The insert and update triggers are replaced by audience-aware ones, and Decrypto gets its
--    three. Insert and status changes write the row of NEW.category's audience; the update
--    triggers now also fire on category (fib_words on status, word, category) but only when the
--    status, the word (fib_words) or the audience actually changed, so moving or merging words
--    between categories of one audience writes nothing to the index. The five delete triggers
--    stay as recreated in step 2: they already remove the ordinal from both rows.
-- 5. Five word_categories triggers recompute a pool's two rows when a category's is_adult flips.
--    A category with words cannot be deleted and a merge re-points words before deleting the
--    source, so no delete trigger is needed.
-- 6. word_category_changes is rebuilt to allow the 'setAudience' operation. No trigger
--    references it and no table references it.
-- 7. drawguess_words.pinyin_initials is dropped: the hint is derived from the word whenever a word
--    is dealt (games/drawguess/pinyinInitials.ts), so a stored copy could only go stale. The
--    column is in no index, trigger, CHECK, foreign key or generated column, so DROP COLUMN does
--    not rebuild the table.
-- One file so the rebuild and the audience-aware triggers apply together: with the verbatim
-- triggers alone on the two-row table a new general word would also land in the adult row.

-- ── 1. category audience ──────────────────────────────────────────────────
ALTER TABLE word_categories ADD COLUMN is_adult INTEGER NOT NULL DEFAULT 0 CHECK (is_adult IN (0, 1));

-- ── 2. word_draw_index keyed by audience; referencing triggers verbatim ──
DROP TRIGGER drawguess_words_draw_insert;
DROP TRIGGER drawguess_words_draw_delete;
DROP TRIGGER drawguess_words_draw_update;
DROP TRIGGER undercover_word_pairs_draw_insert;
DROP TRIGGER undercover_word_pairs_draw_delete;
DROP TRIGGER undercover_word_pairs_draw_update;
DROP TRIGGER drawbluff_words_draw_insert;
DROP TRIGGER drawbluff_words_draw_delete;
DROP TRIGGER drawbluff_words_draw_update;
DROP TRIGGER fib_word_sequence_draw_insert;
DROP TRIGGER fib_word_sequence_draw_delete;
DROP TRIGGER fib_words_draw_insert;
DROP TRIGGER fib_words_draw_delete;
DROP TRIGGER fib_words_draw_update;

CREATE TABLE word_draw_index_next (
  pool TEXT NOT NULL REFERENCES word_games(game), -- Word source; never shared between games.
  is_adult INTEGER NOT NULL CHECK (is_adult IN (0, 1)), -- Audience of the categories this row holds.
  members TEXT NOT NULL DEFAULT ',' CHECK (members GLOB ',*' AND substr(members, -1) = ','), -- Drawable ordinals, e.g. ",3,17,42,".
  PRIMARY KEY (pool, is_adult)
) WITHOUT ROWID;

INSERT INTO word_draw_index_next (pool, is_adult, members)
SELECT pool, 0, members FROM word_draw_index;
INSERT INTO word_draw_index_next (pool, is_adult, members)
SELECT pool, 1, ',' FROM word_draw_index;

DROP TABLE word_draw_index;
ALTER TABLE word_draw_index_next RENAME TO word_draw_index;

CREATE TRIGGER drawguess_words_draw_insert
AFTER INSERT ON drawguess_words
BEGIN
  UPDATE word_draw_ordinals SET last_ordinal = last_ordinal + 1 WHERE pool = 'drawguess';
  UPDATE drawguess_words
  SET draw_ordinal = (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'drawguess')
  WHERE id = NEW.id;
  UPDATE word_draw_index
  SET members = members || (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'drawguess') || ','
  WHERE pool = 'drawguess' AND NEW.status = 'active';
END;

CREATE TRIGGER drawguess_words_draw_delete
AFTER DELETE ON drawguess_words
WHEN OLD.draw_ordinal IS NOT NULL
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'drawguess';
END;

CREATE TRIGGER drawguess_words_draw_update
AFTER UPDATE OF status ON drawguess_words
WHEN NEW.draw_ordinal IS NOT NULL
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'drawguess';
  UPDATE word_draw_index
  SET members = members || NEW.draw_ordinal || ','
  WHERE pool = 'drawguess' AND NEW.status = 'active';
END;

CREATE TRIGGER undercover_word_pairs_draw_insert
AFTER INSERT ON undercover_word_pairs
BEGIN
  UPDATE word_draw_ordinals SET last_ordinal = last_ordinal + 1 WHERE pool = 'undercover';
  UPDATE undercover_word_pairs
  SET draw_ordinal = (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'undercover')
  WHERE id = NEW.id;
  UPDATE word_draw_index
  SET members = members || (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'undercover') || ','
  WHERE pool = 'undercover' AND NEW.status = 'active';
END;

CREATE TRIGGER undercover_word_pairs_draw_delete
AFTER DELETE ON undercover_word_pairs
WHEN OLD.draw_ordinal IS NOT NULL
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'undercover';
END;

CREATE TRIGGER undercover_word_pairs_draw_update
AFTER UPDATE OF status ON undercover_word_pairs
WHEN NEW.draw_ordinal IS NOT NULL
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'undercover';
  UPDATE word_draw_index
  SET members = members || NEW.draw_ordinal || ','
  WHERE pool = 'undercover' AND NEW.status = 'active';
END;

CREATE TRIGGER drawbluff_words_draw_insert AFTER INSERT ON drawbluff_words
BEGIN
  UPDATE word_draw_ordinals SET last_ordinal = last_ordinal + 1 WHERE pool = 'drawbluff';
  UPDATE drawbluff_words
  SET draw_ordinal = (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'drawbluff')
  WHERE id = NEW.id;
  UPDATE word_draw_index
  SET members = members || (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'drawbluff') || ','
  WHERE pool = 'drawbluff' AND NEW.status = 'active';
END;

CREATE TRIGGER drawbluff_words_draw_delete AFTER DELETE ON drawbluff_words
WHEN OLD.draw_ordinal IS NOT NULL
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'drawbluff';
END;

CREATE TRIGGER drawbluff_words_draw_update AFTER UPDATE OF status ON drawbluff_words
WHEN NEW.draw_ordinal IS NOT NULL
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'drawbluff';
  UPDATE word_draw_index
  SET members = members || NEW.draw_ordinal || ','
  WHERE pool = 'drawbluff' AND NEW.status = 'active';
END;

CREATE TRIGGER fib_word_sequence_draw_insert
AFTER INSERT ON fib_word_sequence
BEGIN
  UPDATE word_draw_index
  SET members = members || NEW.id || ','
  WHERE pool = 'fibking'
    AND EXISTS (SELECT 1 FROM fib_words WHERE word = NEW.word AND status = 'active')
    AND instr(members, ',' || NEW.id || ',') = 0;
END;

CREATE TRIGGER fib_word_sequence_draw_delete
AFTER DELETE ON fib_word_sequence
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.id || ',', ',')
  WHERE pool = 'fibking';
END;

CREATE TRIGGER fib_words_draw_insert
AFTER INSERT ON fib_words
WHEN NEW.status = 'active'
BEGIN
  UPDATE word_draw_index
  SET members = members || (SELECT id FROM fib_word_sequence WHERE word = NEW.word) || ','
  WHERE pool = 'fibking'
    AND EXISTS (SELECT 1 FROM fib_word_sequence WHERE word = NEW.word)
    AND instr(members, ',' || (SELECT id FROM fib_word_sequence WHERE word = NEW.word) || ',') = 0;
END;

CREATE TRIGGER fib_words_draw_delete
AFTER DELETE ON fib_words
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || (SELECT id FROM fib_word_sequence WHERE word = OLD.word) || ',', ',')
  WHERE pool = 'fibking'
    AND EXISTS (SELECT 1 FROM fib_word_sequence WHERE word = OLD.word);
END;

CREATE TRIGGER fib_words_draw_update
AFTER UPDATE OF status, word ON fib_words
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || (SELECT id FROM fib_word_sequence WHERE word = OLD.word) || ',', ',')
  WHERE pool = 'fibking'
    AND EXISTS (SELECT 1 FROM fib_word_sequence WHERE word = OLD.word);
  UPDATE word_draw_index
  SET members = members || (SELECT id FROM fib_word_sequence WHERE word = NEW.word) || ','
  WHERE pool = 'fibking' AND NEW.status = 'active'
    AND EXISTS (SELECT 1 FROM fib_word_sequence WHERE word = NEW.word);
END;

-- ── 3. decrypto joins the shared draw ────────────────────────────────────
ALTER TABLE decrypto_words ADD COLUMN draw_ordinal INTEGER; -- Trigger-assigned, stable, never reused.
UPDATE decrypto_words SET draw_ordinal = rowid;
CREATE UNIQUE INDEX idx_decrypto_words_draw_ordinal ON decrypto_words(draw_ordinal);
DROP INDEX idx_decrypto_words_active;

INSERT INTO word_draw_ordinals (pool, last_ordinal)
SELECT 'decrypto', COALESCE(MAX(draw_ordinal), 0) FROM decrypto_words;

-- Every category is general here, so every active word belongs to the general row.
INSERT INTO word_draw_index (pool, is_adult, members)
VALUES
  (
    'decrypto',
    0,
    ',' || COALESCE((
      SELECT group_concat(draw_ordinal, ',') || ',' FROM decrypto_words WHERE status = 'active'
    ), '')
  ),
  ('decrypto', 1, ',');

CREATE TRIGGER decrypto_words_draw_ordinal_immutable
BEFORE UPDATE OF draw_ordinal ON decrypto_words
WHEN OLD.draw_ordinal IS NOT NULL AND NEW.draw_ordinal IS NOT OLD.draw_ordinal
BEGIN
  SELECT RAISE(ABORT, 'decrypto_words.draw_ordinal is immutable');
END;

CREATE TRIGGER drawbluff_words_draw_ordinal_immutable
BEFORE UPDATE OF draw_ordinal ON drawbluff_words
WHEN OLD.draw_ordinal IS NOT NULL AND NEW.draw_ordinal IS NOT OLD.draw_ordinal
BEGIN
  SELECT RAISE(ABORT, 'drawbluff_words.draw_ordinal is immutable');
END;

-- ── 4. audience-aware draw triggers ──────────────────────────────────────
DROP TRIGGER drawguess_words_draw_insert;
DROP TRIGGER drawguess_words_draw_update;
DROP TRIGGER undercover_word_pairs_draw_insert;
DROP TRIGGER undercover_word_pairs_draw_update;
DROP TRIGGER drawbluff_words_draw_insert;
DROP TRIGGER drawbluff_words_draw_update;
DROP TRIGGER fib_word_sequence_draw_insert;
DROP TRIGGER fib_words_draw_insert;
DROP TRIGGER fib_words_draw_update;

CREATE TRIGGER drawguess_words_draw_insert
AFTER INSERT ON drawguess_words
BEGIN
  UPDATE word_draw_ordinals SET last_ordinal = last_ordinal + 1 WHERE pool = 'drawguess';
  UPDATE drawguess_words
  SET draw_ordinal = (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'drawguess')
  WHERE id = NEW.id;
  UPDATE word_draw_index
  SET members = members || (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'drawguess') || ','
  WHERE pool = 'drawguess' AND NEW.status = 'active'
    AND is_adult = (SELECT is_adult FROM word_categories WHERE game = 'drawguess' AND id = NEW.category);
END;

CREATE TRIGGER drawguess_words_draw_update
AFTER UPDATE OF status, category ON drawguess_words
WHEN NEW.draw_ordinal IS NOT NULL
  AND (
    NEW.status IS NOT OLD.status
    OR (SELECT is_adult FROM word_categories WHERE game = 'drawguess' AND id = OLD.category)
      IS NOT (SELECT is_adult FROM word_categories WHERE game = 'drawguess' AND id = NEW.category)
  )
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'drawguess';
  UPDATE word_draw_index
  SET members = members || NEW.draw_ordinal || ','
  WHERE pool = 'drawguess' AND NEW.status = 'active'
    AND is_adult = (SELECT is_adult FROM word_categories WHERE game = 'drawguess' AND id = NEW.category);
END;

CREATE TRIGGER undercover_word_pairs_draw_insert
AFTER INSERT ON undercover_word_pairs
BEGIN
  UPDATE word_draw_ordinals SET last_ordinal = last_ordinal + 1 WHERE pool = 'undercover';
  UPDATE undercover_word_pairs
  SET draw_ordinal = (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'undercover')
  WHERE id = NEW.id;
  UPDATE word_draw_index
  SET members = members || (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'undercover') || ','
  WHERE pool = 'undercover' AND NEW.status = 'active'
    AND is_adult = (SELECT is_adult FROM word_categories WHERE game = 'undercover' AND id = NEW.category);
END;

CREATE TRIGGER undercover_word_pairs_draw_update
AFTER UPDATE OF status, category ON undercover_word_pairs
WHEN NEW.draw_ordinal IS NOT NULL
  AND (
    NEW.status IS NOT OLD.status
    OR (SELECT is_adult FROM word_categories WHERE game = 'undercover' AND id = OLD.category)
      IS NOT (SELECT is_adult FROM word_categories WHERE game = 'undercover' AND id = NEW.category)
  )
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'undercover';
  UPDATE word_draw_index
  SET members = members || NEW.draw_ordinal || ','
  WHERE pool = 'undercover' AND NEW.status = 'active'
    AND is_adult = (SELECT is_adult FROM word_categories WHERE game = 'undercover' AND id = NEW.category);
END;

CREATE TRIGGER drawbluff_words_draw_insert
AFTER INSERT ON drawbluff_words
BEGIN
  UPDATE word_draw_ordinals SET last_ordinal = last_ordinal + 1 WHERE pool = 'drawbluff';
  UPDATE drawbluff_words
  SET draw_ordinal = (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'drawbluff')
  WHERE id = NEW.id;
  UPDATE word_draw_index
  SET members = members || (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'drawbluff') || ','
  WHERE pool = 'drawbluff' AND NEW.status = 'active'
    AND is_adult = (SELECT is_adult FROM word_categories WHERE game = 'drawbluff' AND id = NEW.category);
END;

CREATE TRIGGER drawbluff_words_draw_update
AFTER UPDATE OF status, category ON drawbluff_words
WHEN NEW.draw_ordinal IS NOT NULL
  AND (
    NEW.status IS NOT OLD.status
    OR (SELECT is_adult FROM word_categories WHERE game = 'drawbluff' AND id = OLD.category)
      IS NOT (SELECT is_adult FROM word_categories WHERE game = 'drawbluff' AND id = NEW.category)
  )
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'drawbluff';
  UPDATE word_draw_index
  SET members = members || NEW.draw_ordinal || ','
  WHERE pool = 'drawbluff' AND NEW.status = 'active'
    AND is_adult = (SELECT is_adult FROM word_categories WHERE game = 'drawbluff' AND id = NEW.category);
END;

CREATE TRIGGER decrypto_words_draw_insert
AFTER INSERT ON decrypto_words
BEGIN
  UPDATE word_draw_ordinals SET last_ordinal = last_ordinal + 1 WHERE pool = 'decrypto';
  UPDATE decrypto_words
  SET draw_ordinal = (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'decrypto')
  WHERE id = NEW.id;
  UPDATE word_draw_index
  SET members = members || (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'decrypto') || ','
  WHERE pool = 'decrypto' AND NEW.status = 'active'
    AND is_adult = (SELECT is_adult FROM word_categories WHERE game = 'decrypto' AND id = NEW.category);
END;

CREATE TRIGGER decrypto_words_draw_update
AFTER UPDATE OF status, category ON decrypto_words
WHEN NEW.draw_ordinal IS NOT NULL
  AND (
    NEW.status IS NOT OLD.status
    OR (SELECT is_adult FROM word_categories WHERE game = 'decrypto' AND id = OLD.category)
      IS NOT (SELECT is_adult FROM word_categories WHERE game = 'decrypto' AND id = NEW.category)
  )
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'decrypto';
  UPDATE word_draw_index
  SET members = members || NEW.draw_ordinal || ','
  WHERE pool = 'decrypto' AND NEW.status = 'active'
    AND is_adult = (SELECT is_adult FROM word_categories WHERE game = 'decrypto' AND id = NEW.category);
END;

CREATE TRIGGER decrypto_words_draw_delete
AFTER DELETE ON decrypto_words
WHEN OLD.draw_ordinal IS NOT NULL
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'decrypto';
END;

-- fib_word_sequence insert: the audience is the category of the active fib_words row with the
-- same word; no active row means the subquery is NULL and nothing is added (as before).
CREATE TRIGGER fib_word_sequence_draw_insert
AFTER INSERT ON fib_word_sequence
BEGIN
  UPDATE word_draw_index
  SET members = members || NEW.id || ','
  WHERE pool = 'fibking'
    AND is_adult = (
      SELECT c.is_adult
      FROM fib_words w
      JOIN word_categories c ON c.game = 'fibking' AND c.id = w.category
      WHERE w.word = NEW.word AND w.status = 'active'
    )
    AND instr(members, ',' || NEW.id || ',') = 0;
END;

-- fib_words insert: the ordinal is fib_word_sequence.id for NEW.word; the audience is NEW.category.
CREATE TRIGGER fib_words_draw_insert
AFTER INSERT ON fib_words
WHEN NEW.status = 'active'
BEGIN
  UPDATE word_draw_index
  SET members = members || (SELECT id FROM fib_word_sequence WHERE word = NEW.word) || ','
  WHERE pool = 'fibking'
    AND is_adult = (SELECT is_adult FROM word_categories WHERE game = 'fibking' AND id = NEW.category)
    AND EXISTS (SELECT 1 FROM fib_word_sequence WHERE word = NEW.word)
    AND instr(members, ',' || (SELECT id FROM fib_word_sequence WHERE word = NEW.word) || ',') = 0;
END;

-- fib_words update: removes OLD.word's ordinal from both rows, then adds NEW.word's ordinal to
-- the row of NEW.category's audience when active. Fires only when the status, the word or the
-- audience changed, so moving a word between categories of one audience writes nothing.
CREATE TRIGGER fib_words_draw_update
AFTER UPDATE OF status, word, category ON fib_words
WHEN NEW.status IS NOT OLD.status
  OR NEW.word IS NOT OLD.word
  OR (SELECT is_adult FROM word_categories WHERE game = 'fibking' AND id = OLD.category)
    IS NOT (SELECT is_adult FROM word_categories WHERE game = 'fibking' AND id = NEW.category)
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || (SELECT id FROM fib_word_sequence WHERE word = OLD.word) || ',', ',')
  WHERE pool = 'fibking'
    AND EXISTS (SELECT 1 FROM fib_word_sequence WHERE word = OLD.word);
  UPDATE word_draw_index
  SET members = members || (SELECT id FROM fib_word_sequence WHERE word = NEW.word) || ','
  WHERE pool = 'fibking' AND NEW.status = 'active'
    AND is_adult = (SELECT is_adult FROM word_categories WHERE game = 'fibking' AND id = NEW.category)
    AND EXISTS (SELECT 1 FROM fib_word_sequence WHERE word = NEW.word);
END;

-- ── 5. a category's audience flip recomputes its pool's two rows ─────────
CREATE TRIGGER word_categories_drawguess_audience
AFTER UPDATE OF is_adult ON word_categories
WHEN NEW.game = 'drawguess' AND NEW.is_adult IS NOT OLD.is_adult
BEGIN
  UPDATE word_draw_index
  SET members = ',' || COALESCE((
    SELECT group_concat(w.draw_ordinal, ',') || ','
    FROM drawguess_words w
    JOIN word_categories c ON c.game = 'drawguess' AND c.id = w.category
    WHERE w.status = 'active' AND w.draw_ordinal IS NOT NULL
      AND c.is_adult = word_draw_index.is_adult
  ), '')
  WHERE pool = 'drawguess';
END;

CREATE TRIGGER word_categories_undercover_audience
AFTER UPDATE OF is_adult ON word_categories
WHEN NEW.game = 'undercover' AND NEW.is_adult IS NOT OLD.is_adult
BEGIN
  UPDATE word_draw_index
  SET members = ',' || COALESCE((
    SELECT group_concat(w.draw_ordinal, ',') || ','
    FROM undercover_word_pairs w
    JOIN word_categories c ON c.game = 'undercover' AND c.id = w.category
    WHERE w.status = 'active' AND w.draw_ordinal IS NOT NULL
      AND c.is_adult = word_draw_index.is_adult
  ), '')
  WHERE pool = 'undercover';
END;

CREATE TRIGGER word_categories_drawbluff_audience
AFTER UPDATE OF is_adult ON word_categories
WHEN NEW.game = 'drawbluff' AND NEW.is_adult IS NOT OLD.is_adult
BEGIN
  UPDATE word_draw_index
  SET members = ',' || COALESCE((
    SELECT group_concat(w.draw_ordinal, ',') || ','
    FROM drawbluff_words w
    JOIN word_categories c ON c.game = 'drawbluff' AND c.id = w.category
    WHERE w.status = 'active' AND w.draw_ordinal IS NOT NULL
      AND c.is_adult = word_draw_index.is_adult
  ), '')
  WHERE pool = 'drawbluff';
END;

CREATE TRIGGER word_categories_decrypto_audience
AFTER UPDATE OF is_adult ON word_categories
WHEN NEW.game = 'decrypto' AND NEW.is_adult IS NOT OLD.is_adult
BEGIN
  UPDATE word_draw_index
  SET members = ',' || COALESCE((
    SELECT group_concat(w.draw_ordinal, ',') || ','
    FROM decrypto_words w
    JOIN word_categories c ON c.game = 'decrypto' AND c.id = w.category
    WHERE w.status = 'active' AND w.draw_ordinal IS NOT NULL
      AND c.is_adult = word_draw_index.is_adult
  ), '')
  WHERE pool = 'decrypto';
END;

CREATE TRIGGER word_categories_fibking_audience
AFTER UPDATE OF is_adult ON word_categories
WHEN NEW.game = 'fibking' AND NEW.is_adult IS NOT OLD.is_adult
BEGIN
  UPDATE word_draw_index
  SET members = ',' || COALESCE((
    SELECT group_concat(s.id, ',') || ','
    FROM fib_word_sequence s
    JOIN fib_words w ON w.word = s.word
    JOIN word_categories c ON c.game = 'fibking' AND c.id = w.category
    WHERE w.status = 'active' AND c.is_adult = word_draw_index.is_adult
  ), '')
  WHERE pool = 'fibking';
END;

-- ── 6. audit: setAudience ────────────────────────────────────────────────
CREATE TABLE word_category_changes_next (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL REFERENCES word_games(game),
  operation TEXT NOT NULL CHECK (operation IN (
    'create', 'rename', 'reorder', 'moveWords', 'movePacks', 'mergeSubmissions', 'merge',
    'delete', 'addSearch', 'setAudience'
  )),
  -- NULL only for reorder, which touches the whole list.
  category TEXT,
  target_category TEXT,
  detail_json TEXT NOT NULL CHECK (json_valid(detail_json)),
  created_at TEXT NOT NULL
);

INSERT INTO word_category_changes_next (
  id, game, operation, category, target_category, detail_json, created_at
)
SELECT id, game, operation, category, target_category, detail_json, created_at
FROM word_category_changes;

DROP TABLE word_category_changes;
ALTER TABLE word_category_changes_next RENAME TO word_category_changes;

CREATE INDEX idx_word_category_changes_game_created ON word_category_changes(game, created_at);

-- ── 7. the DrawGuess hint is derived, never stored ───────────────────────
ALTER TABLE drawguess_words DROP COLUMN pinyin_initials;
