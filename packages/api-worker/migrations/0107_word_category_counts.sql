-- Admin word-library counts are maintained, not recounted (features/admin/gameWords.ts,
-- platform/wordSupply/categories.ts). Before this file every library page open regrouped
-- word_submission_items, all five word tables and all five pack tables, about 10,000-15,000 rows read.
--
-- 1. word_category_counts: one row per word_categories row, created by a word_categories trigger and
--    removed with its category (a category is deleted only once nothing references it, so its row
--    is all zeros then). Columns: submission items per status, model review verdicts (the same
--    accepted/rejected split the dashboard computed from review_json), words active/total and packs.
--    Triggers on word_submission_items, the five word tables and the five pack tables keep it exact
--    in the writing statement's transaction. A change inside one category writes the row once; a
--    category move writes the two rows. Readers sum a game's rows (about one row per category).
-- 2. word_submission_limits drops awaiting_review_count, awaiting_publication_count, failed_count and
--    published_count: they are sums of word_category_counts. The two triggers maintaining them are
--    replaced: word_submission_items_insert keeps only the open-item counters (pending_count, agent
--    pending_count) and word_submission_items_status_counts is dropped, so a submission status change
--    still writes one counter row. The intake cap (pending_count CHECK) is unchanged.
-- 3. idx_word_submission_batches_game_created serves the library stream: it reads the game's batches
--    in (created_at, id) order and each batch's items through idx_word_submission_items_batch, so a
--    page stops after its rows instead of sorting every item of the game.

-- ── 1. word_category_counts ───────────────────────────────────────────────
CREATE TABLE word_category_counts (
  game TEXT NOT NULL,
  category TEXT NOT NULL,
  submissions_pending INTEGER NOT NULL DEFAULT 0 CHECK (submissions_pending >= 0),
  submissions_approved INTEGER NOT NULL DEFAULT 0 CHECK (submissions_approved >= 0),
  submissions_reviewing INTEGER NOT NULL DEFAULT 0 CHECK (submissions_reviewing >= 0),
  submissions_passed INTEGER NOT NULL DEFAULT 0 CHECK (submissions_passed >= 0),
  submissions_rejected INTEGER NOT NULL DEFAULT 0 CHECK (submissions_rejected >= 0),
  submissions_failed INTEGER NOT NULL DEFAULT 0 CHECK (submissions_failed >= 0),
  submissions_published INTEGER NOT NULL DEFAULT 0 CHECK (submissions_published >= 0),
  submissions_dismissed INTEGER NOT NULL DEFAULT 0 CHECK (submissions_dismissed >= 0),
  submissions_unpublished INTEGER NOT NULL DEFAULT 0 CHECK (submissions_unpublished >= 0),
  submissions_duplicate INTEGER NOT NULL DEFAULT 0 CHECK (submissions_duplicate >= 0),
  reviews_accepted INTEGER NOT NULL DEFAULT 0 CHECK (reviews_accepted >= 0), -- review_json.passed is 1
  reviews_rejected INTEGER NOT NULL DEFAULT 0 CHECK (reviews_rejected >= 0), -- any other review_json
  words_active INTEGER NOT NULL DEFAULT 0 CHECK (words_active >= 0),
  words_total INTEGER NOT NULL DEFAULT 0 CHECK (words_total >= words_active),
  packs INTEGER NOT NULL DEFAULT 0 CHECK (packs >= 0),
  PRIMARY KEY (game, category),
  FOREIGN KEY (game, category) REFERENCES word_categories(game, id) ON DELETE CASCADE
) WITHOUT ROWID;

-- Backfill before any counting trigger exists, so nothing is counted twice.
WITH
  submissions AS (
    SELECT game, category,
      SUM(status = 'pending') AS status_pending,
      SUM(status = 'approved') AS status_approved,
      SUM(status = 'reviewing') AS status_reviewing,
      SUM(status = 'passed') AS status_passed,
      SUM(status = 'rejected') AS status_rejected,
      SUM(status = 'failed') AS status_failed,
      SUM(status = 'published') AS status_published,
      SUM(status = 'dismissed') AS status_dismissed,
      SUM(status = 'unpublished') AS status_unpublished,
      SUM(status = 'duplicate') AS status_duplicate,
      SUM(json_extract(review_json, '$.passed') IS 1) AS reviews_accepted,
      SUM(review_json IS NOT NULL AND json_extract(review_json, '$.passed') IS NOT 1) AS reviews_rejected
    FROM word_submission_items GROUP BY game, category
  ),
  words AS (
    SELECT game, category, SUM(status = 'active') AS active, COUNT(*) AS total FROM (
      SELECT game, category, status FROM fib_words
      UNION ALL
      SELECT game, category, status FROM undercover_word_pairs
      UNION ALL
      SELECT game, category, status FROM drawguess_words
      UNION ALL
      SELECT game, category, status FROM decrypto_words
      UNION ALL
      SELECT game, category, status FROM drawbluff_words
    ) GROUP BY game, category
  ),
  packs AS (
    SELECT game, category, COUNT(*) AS count FROM (
      SELECT game, category FROM fib_word_packs
      UNION ALL
      SELECT game, category FROM undercover_word_packs
      UNION ALL
      SELECT game, category FROM drawguess_word_packs
      UNION ALL
      SELECT game, category FROM decrypto_word_packs
      UNION ALL
      SELECT game, category FROM drawbluff_word_packs
    ) GROUP BY game, category
  )
INSERT INTO word_category_counts (game, category,
  submissions_pending,
  submissions_approved,
  submissions_reviewing,
  submissions_passed,
  submissions_rejected,
  submissions_failed,
  submissions_published,
  submissions_dismissed,
  submissions_unpublished,
  submissions_duplicate,
  reviews_accepted,
  reviews_rejected,
  words_active,
  words_total,
  packs)
SELECT c.game, c.id,
  COALESCE(s.status_pending, 0),
  COALESCE(s.status_approved, 0),
  COALESCE(s.status_reviewing, 0),
  COALESCE(s.status_passed, 0),
  COALESCE(s.status_rejected, 0),
  COALESCE(s.status_failed, 0),
  COALESCE(s.status_published, 0),
  COALESCE(s.status_dismissed, 0),
  COALESCE(s.status_unpublished, 0),
  COALESCE(s.status_duplicate, 0),
  COALESCE(s.reviews_accepted, 0), COALESCE(s.reviews_rejected, 0),
  COALESCE(w.active, 0), COALESCE(w.total, 0), COALESCE(p.count, 0)
FROM word_categories c
LEFT JOIN submissions s ON s.game = c.game AND s.category = c.id
LEFT JOIN words w ON w.game = c.game AND w.category = c.id
LEFT JOIN packs p ON p.game = c.game AND p.category = c.id;

CREATE TRIGGER word_categories_counts_insert
AFTER INSERT ON word_categories
BEGIN
  INSERT INTO word_category_counts (game, category) VALUES (NEW.game, NEW.id);
END;

CREATE TRIGGER word_submission_items_counts_insert
AFTER INSERT ON word_submission_items
BEGIN
  UPDATE word_category_counts SET
    submissions_pending = submissions_pending + (NEW.status = 'pending'),
    submissions_approved = submissions_approved + (NEW.status = 'approved'),
    submissions_reviewing = submissions_reviewing + (NEW.status = 'reviewing'),
    submissions_passed = submissions_passed + (NEW.status = 'passed'),
    submissions_rejected = submissions_rejected + (NEW.status = 'rejected'),
    submissions_failed = submissions_failed + (NEW.status = 'failed'),
    submissions_published = submissions_published + (NEW.status = 'published'),
    submissions_dismissed = submissions_dismissed + (NEW.status = 'dismissed'),
    submissions_unpublished = submissions_unpublished + (NEW.status = 'unpublished'),
    submissions_duplicate = submissions_duplicate + (NEW.status = 'duplicate'),
    reviews_accepted = reviews_accepted + (json_extract(NEW.review_json, '$.passed') IS 1),
    reviews_rejected = reviews_rejected + (NEW.review_json IS NOT NULL AND json_extract(NEW.review_json, '$.passed') IS NOT 1)
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER word_submission_items_counts_delete
AFTER DELETE ON word_submission_items
BEGIN
  UPDATE word_category_counts SET
    submissions_pending = submissions_pending - (OLD.status = 'pending'),
    submissions_approved = submissions_approved - (OLD.status = 'approved'),
    submissions_reviewing = submissions_reviewing - (OLD.status = 'reviewing'),
    submissions_passed = submissions_passed - (OLD.status = 'passed'),
    submissions_rejected = submissions_rejected - (OLD.status = 'rejected'),
    submissions_failed = submissions_failed - (OLD.status = 'failed'),
    submissions_published = submissions_published - (OLD.status = 'published'),
    submissions_dismissed = submissions_dismissed - (OLD.status = 'dismissed'),
    submissions_unpublished = submissions_unpublished - (OLD.status = 'unpublished'),
    submissions_duplicate = submissions_duplicate - (OLD.status = 'duplicate'),
    reviews_accepted = reviews_accepted - (json_extract(OLD.review_json, '$.passed') IS 1),
    reviews_rejected = reviews_rejected - (OLD.review_json IS NOT NULL AND json_extract(OLD.review_json, '$.passed') IS NOT 1)
  WHERE game = OLD.game AND category = OLD.category;
END;

-- Same category: one counter row, written once, only when a counted bucket changes.
CREATE TRIGGER word_submission_items_counts_update
AFTER UPDATE OF status, review_json, category ON word_submission_items
WHEN NEW.category = OLD.category
  AND (NEW.status <> OLD.status OR (CASE WHEN NEW.review_json IS NULL THEN 0 WHEN json_extract(NEW.review_json, '$.passed') IS 1 THEN 1 ELSE 2 END) <> (CASE WHEN OLD.review_json IS NULL THEN 0 WHEN json_extract(OLD.review_json, '$.passed') IS 1 THEN 1 ELSE 2 END))
BEGIN
  UPDATE word_category_counts SET
    submissions_pending = submissions_pending + (NEW.status = 'pending') - (OLD.status = 'pending'),
    submissions_approved = submissions_approved + (NEW.status = 'approved') - (OLD.status = 'approved'),
    submissions_reviewing = submissions_reviewing + (NEW.status = 'reviewing') - (OLD.status = 'reviewing'),
    submissions_passed = submissions_passed + (NEW.status = 'passed') - (OLD.status = 'passed'),
    submissions_rejected = submissions_rejected + (NEW.status = 'rejected') - (OLD.status = 'rejected'),
    submissions_failed = submissions_failed + (NEW.status = 'failed') - (OLD.status = 'failed'),
    submissions_published = submissions_published + (NEW.status = 'published') - (OLD.status = 'published'),
    submissions_dismissed = submissions_dismissed + (NEW.status = 'dismissed') - (OLD.status = 'dismissed'),
    submissions_unpublished = submissions_unpublished + (NEW.status = 'unpublished') - (OLD.status = 'unpublished'),
    submissions_duplicate = submissions_duplicate + (NEW.status = 'duplicate') - (OLD.status = 'duplicate'),
    reviews_accepted = reviews_accepted + (json_extract(NEW.review_json, '$.passed') IS 1) - (json_extract(OLD.review_json, '$.passed') IS 1),
    reviews_rejected = reviews_rejected + (NEW.review_json IS NOT NULL AND json_extract(NEW.review_json, '$.passed') IS NOT 1) - (OLD.review_json IS NOT NULL AND json_extract(OLD.review_json, '$.passed') IS NOT 1)
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER word_submission_items_counts_move
AFTER UPDATE OF status, review_json, category ON word_submission_items
WHEN NEW.category <> OLD.category
BEGIN
  UPDATE word_category_counts SET
    submissions_pending = submissions_pending - (OLD.status = 'pending'),
    submissions_approved = submissions_approved - (OLD.status = 'approved'),
    submissions_reviewing = submissions_reviewing - (OLD.status = 'reviewing'),
    submissions_passed = submissions_passed - (OLD.status = 'passed'),
    submissions_rejected = submissions_rejected - (OLD.status = 'rejected'),
    submissions_failed = submissions_failed - (OLD.status = 'failed'),
    submissions_published = submissions_published - (OLD.status = 'published'),
    submissions_dismissed = submissions_dismissed - (OLD.status = 'dismissed'),
    submissions_unpublished = submissions_unpublished - (OLD.status = 'unpublished'),
    submissions_duplicate = submissions_duplicate - (OLD.status = 'duplicate'),
    reviews_accepted = reviews_accepted - (json_extract(OLD.review_json, '$.passed') IS 1),
    reviews_rejected = reviews_rejected - (OLD.review_json IS NOT NULL AND json_extract(OLD.review_json, '$.passed') IS NOT 1)
  WHERE game = OLD.game AND category = OLD.category;
  UPDATE word_category_counts SET
    submissions_pending = submissions_pending + (NEW.status = 'pending'),
    submissions_approved = submissions_approved + (NEW.status = 'approved'),
    submissions_reviewing = submissions_reviewing + (NEW.status = 'reviewing'),
    submissions_passed = submissions_passed + (NEW.status = 'passed'),
    submissions_rejected = submissions_rejected + (NEW.status = 'rejected'),
    submissions_failed = submissions_failed + (NEW.status = 'failed'),
    submissions_published = submissions_published + (NEW.status = 'published'),
    submissions_dismissed = submissions_dismissed + (NEW.status = 'dismissed'),
    submissions_unpublished = submissions_unpublished + (NEW.status = 'unpublished'),
    submissions_duplicate = submissions_duplicate + (NEW.status = 'duplicate'),
    reviews_accepted = reviews_accepted + (json_extract(NEW.review_json, '$.passed') IS 1),
    reviews_rejected = reviews_rejected + (NEW.review_json IS NOT NULL AND json_extract(NEW.review_json, '$.passed') IS NOT 1)
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER fib_words_counts_insert
AFTER INSERT ON fib_words
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active'), words_total = words_total + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER fib_words_counts_delete
AFTER DELETE ON fib_words
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active - (OLD.status = 'active'), words_total = words_total - 1
  WHERE game = OLD.game AND category = OLD.category;
END;

CREATE TRIGGER fib_words_counts_update
AFTER UPDATE OF status, category ON fib_words
WHEN NEW.category = OLD.category AND NEW.status <> OLD.status
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active') - (OLD.status = 'active')
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER fib_words_counts_move
AFTER UPDATE OF status, category ON fib_words
WHEN NEW.category <> OLD.category
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active - (OLD.status = 'active'), words_total = words_total - 1
  WHERE game = OLD.game AND category = OLD.category;
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active'), words_total = words_total + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER undercover_word_pairs_counts_insert
AFTER INSERT ON undercover_word_pairs
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active'), words_total = words_total + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER undercover_word_pairs_counts_delete
AFTER DELETE ON undercover_word_pairs
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active - (OLD.status = 'active'), words_total = words_total - 1
  WHERE game = OLD.game AND category = OLD.category;
END;

CREATE TRIGGER undercover_word_pairs_counts_update
AFTER UPDATE OF status, category ON undercover_word_pairs
WHEN NEW.category = OLD.category AND NEW.status <> OLD.status
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active') - (OLD.status = 'active')
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER undercover_word_pairs_counts_move
AFTER UPDATE OF status, category ON undercover_word_pairs
WHEN NEW.category <> OLD.category
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active - (OLD.status = 'active'), words_total = words_total - 1
  WHERE game = OLD.game AND category = OLD.category;
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active'), words_total = words_total + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER drawguess_words_counts_insert
AFTER INSERT ON drawguess_words
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active'), words_total = words_total + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER drawguess_words_counts_delete
AFTER DELETE ON drawguess_words
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active - (OLD.status = 'active'), words_total = words_total - 1
  WHERE game = OLD.game AND category = OLD.category;
END;

CREATE TRIGGER drawguess_words_counts_update
AFTER UPDATE OF status, category ON drawguess_words
WHEN NEW.category = OLD.category AND NEW.status <> OLD.status
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active') - (OLD.status = 'active')
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER drawguess_words_counts_move
AFTER UPDATE OF status, category ON drawguess_words
WHEN NEW.category <> OLD.category
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active - (OLD.status = 'active'), words_total = words_total - 1
  WHERE game = OLD.game AND category = OLD.category;
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active'), words_total = words_total + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER decrypto_words_counts_insert
AFTER INSERT ON decrypto_words
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active'), words_total = words_total + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER decrypto_words_counts_delete
AFTER DELETE ON decrypto_words
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active - (OLD.status = 'active'), words_total = words_total - 1
  WHERE game = OLD.game AND category = OLD.category;
END;

CREATE TRIGGER decrypto_words_counts_update
AFTER UPDATE OF status, category ON decrypto_words
WHEN NEW.category = OLD.category AND NEW.status <> OLD.status
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active') - (OLD.status = 'active')
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER decrypto_words_counts_move
AFTER UPDATE OF status, category ON decrypto_words
WHEN NEW.category <> OLD.category
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active - (OLD.status = 'active'), words_total = words_total - 1
  WHERE game = OLD.game AND category = OLD.category;
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active'), words_total = words_total + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER drawbluff_words_counts_insert
AFTER INSERT ON drawbluff_words
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active'), words_total = words_total + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER drawbluff_words_counts_delete
AFTER DELETE ON drawbluff_words
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active - (OLD.status = 'active'), words_total = words_total - 1
  WHERE game = OLD.game AND category = OLD.category;
END;

CREATE TRIGGER drawbluff_words_counts_update
AFTER UPDATE OF status, category ON drawbluff_words
WHEN NEW.category = OLD.category AND NEW.status <> OLD.status
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active') - (OLD.status = 'active')
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER drawbluff_words_counts_move
AFTER UPDATE OF status, category ON drawbluff_words
WHEN NEW.category <> OLD.category
BEGIN
  UPDATE word_category_counts
  SET words_active = words_active - (OLD.status = 'active'), words_total = words_total - 1
  WHERE game = OLD.game AND category = OLD.category;
  UPDATE word_category_counts
  SET words_active = words_active + (NEW.status = 'active'), words_total = words_total + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER fib_word_packs_counts_insert
AFTER INSERT ON fib_word_packs
BEGIN
  UPDATE word_category_counts SET packs = packs + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER fib_word_packs_counts_delete
AFTER DELETE ON fib_word_packs
BEGIN
  UPDATE word_category_counts SET packs = packs - 1
  WHERE game = OLD.game AND category = OLD.category;
END;

CREATE TRIGGER fib_word_packs_counts_move
AFTER UPDATE OF category ON fib_word_packs
WHEN NEW.category <> OLD.category
BEGIN
  UPDATE word_category_counts SET packs = packs - 1
  WHERE game = OLD.game AND category = OLD.category;
  UPDATE word_category_counts SET packs = packs + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER undercover_word_packs_counts_insert
AFTER INSERT ON undercover_word_packs
BEGIN
  UPDATE word_category_counts SET packs = packs + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER undercover_word_packs_counts_delete
AFTER DELETE ON undercover_word_packs
BEGIN
  UPDATE word_category_counts SET packs = packs - 1
  WHERE game = OLD.game AND category = OLD.category;
END;

CREATE TRIGGER undercover_word_packs_counts_move
AFTER UPDATE OF category ON undercover_word_packs
WHEN NEW.category <> OLD.category
BEGIN
  UPDATE word_category_counts SET packs = packs - 1
  WHERE game = OLD.game AND category = OLD.category;
  UPDATE word_category_counts SET packs = packs + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER drawguess_word_packs_counts_insert
AFTER INSERT ON drawguess_word_packs
BEGIN
  UPDATE word_category_counts SET packs = packs + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER drawguess_word_packs_counts_delete
AFTER DELETE ON drawguess_word_packs
BEGIN
  UPDATE word_category_counts SET packs = packs - 1
  WHERE game = OLD.game AND category = OLD.category;
END;

CREATE TRIGGER drawguess_word_packs_counts_move
AFTER UPDATE OF category ON drawguess_word_packs
WHEN NEW.category <> OLD.category
BEGIN
  UPDATE word_category_counts SET packs = packs - 1
  WHERE game = OLD.game AND category = OLD.category;
  UPDATE word_category_counts SET packs = packs + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER decrypto_word_packs_counts_insert
AFTER INSERT ON decrypto_word_packs
BEGIN
  UPDATE word_category_counts SET packs = packs + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER decrypto_word_packs_counts_delete
AFTER DELETE ON decrypto_word_packs
BEGIN
  UPDATE word_category_counts SET packs = packs - 1
  WHERE game = OLD.game AND category = OLD.category;
END;

CREATE TRIGGER decrypto_word_packs_counts_move
AFTER UPDATE OF category ON decrypto_word_packs
WHEN NEW.category <> OLD.category
BEGIN
  UPDATE word_category_counts SET packs = packs - 1
  WHERE game = OLD.game AND category = OLD.category;
  UPDATE word_category_counts SET packs = packs + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER drawbluff_word_packs_counts_insert
AFTER INSERT ON drawbluff_word_packs
BEGIN
  UPDATE word_category_counts SET packs = packs + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

CREATE TRIGGER drawbluff_word_packs_counts_delete
AFTER DELETE ON drawbluff_word_packs
BEGIN
  UPDATE word_category_counts SET packs = packs - 1
  WHERE game = OLD.game AND category = OLD.category;
END;

CREATE TRIGGER drawbluff_word_packs_counts_move
AFTER UPDATE OF category ON drawbluff_word_packs
WHEN NEW.category <> OLD.category
BEGIN
  UPDATE word_category_counts SET packs = packs - 1
  WHERE game = OLD.game AND category = OLD.category;
  UPDATE word_category_counts SET packs = packs + 1
  WHERE game = NEW.game AND category = NEW.category;
END;

-- ── 2. word_submission_limits keeps only the intake counters ──────────────
DROP TRIGGER word_submission_items_status_counts;
DROP TRIGGER word_submission_items_insert;
CREATE TRIGGER word_submission_items_insert
AFTER INSERT ON word_submission_items
WHEN NEW.status IN ('pending', 'approved', 'reviewing', 'passed', 'rejected', 'failed')
BEGIN
  UPDATE word_submission_agents SET pending_count = pending_count + 1
    WHERE id = (SELECT agent_id FROM word_submission_batches WHERE id = NEW.batch_id)
      AND id <> '00000000-0000-4000-8000-000000000001';
  UPDATE word_submission_limits SET pending_count = pending_count + 1 WHERE id = 1;
END;
ALTER TABLE word_submission_limits DROP COLUMN awaiting_review_count;
ALTER TABLE word_submission_limits DROP COLUMN awaiting_publication_count;
ALTER TABLE word_submission_limits DROP COLUMN failed_count;
ALTER TABLE word_submission_limits DROP COLUMN published_count;

-- ── 3. library stream index ───────────────────────────────────────────────
CREATE INDEX idx_word_submission_batches_game_created ON word_submission_batches(game, created_at, id);
