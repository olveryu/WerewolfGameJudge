-- Decrypto joins the shared word draw (platform/wordSupply/wordDraw.ts) as pool 'decrypto':
-- decrypto_words gains a trigger-assigned draw_ordinal (backfilled from rowid, as 0067 did for
-- drawguess and 0103 for drawbluff), its word_draw_ordinals and word_draw_index rows, and the
-- three triggers that keep the index equal to the active words. The random-order read that
-- idx_decrypto_words_active served is gone, so the index is dropped; draws read by draw_ordinal.
-- drawbluff_words and decrypto_words also get the draw_ordinal_immutable guard that
-- drawguess_words and undercover_word_pairs carry since 0096.

-- ── decrypto joins the shared draw ────────────────────────────────────────
ALTER TABLE decrypto_words ADD COLUMN draw_ordinal INTEGER; -- Trigger-assigned, stable, never reused.
UPDATE decrypto_words SET draw_ordinal = rowid;
CREATE UNIQUE INDEX idx_decrypto_words_draw_ordinal ON decrypto_words(draw_ordinal);
DROP INDEX idx_decrypto_words_active;

INSERT INTO word_draw_ordinals (pool, last_ordinal)
SELECT 'decrypto', COALESCE(MAX(draw_ordinal), 0) FROM decrypto_words;

INSERT INTO word_draw_index (pool, members)
VALUES (
  'decrypto',
  ',' || COALESCE((
    SELECT group_concat(draw_ordinal, ',') || ',' FROM decrypto_words WHERE status = 'active'
  ), '')
);

CREATE TRIGGER decrypto_words_draw_insert AFTER INSERT ON decrypto_words
BEGIN
  UPDATE word_draw_ordinals SET last_ordinal = last_ordinal + 1 WHERE pool = 'decrypto';
  UPDATE decrypto_words
  SET draw_ordinal = (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'decrypto')
  WHERE id = NEW.id;
  UPDATE word_draw_index
  SET members = members || (SELECT last_ordinal FROM word_draw_ordinals WHERE pool = 'decrypto') || ','
  WHERE pool = 'decrypto' AND NEW.status = 'active';
END;

CREATE TRIGGER decrypto_words_draw_delete AFTER DELETE ON decrypto_words
WHEN OLD.draw_ordinal IS NOT NULL
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'decrypto';
END;

CREATE TRIGGER decrypto_words_draw_update AFTER UPDATE OF status ON decrypto_words
WHEN NEW.draw_ordinal IS NOT NULL
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'decrypto';
  UPDATE word_draw_index
  SET members = members || NEW.draw_ordinal || ','
  WHERE pool = 'decrypto' AND NEW.status = 'active';
END;

-- ── draw ordinals never change once assigned (same guard as 0096) ─────────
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
