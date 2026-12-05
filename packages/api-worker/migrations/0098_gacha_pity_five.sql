-- Gacha pity threshold 10 → 5 (gacha five-pull plan §1.4).
--
-- user_stats.normal_pity / golden_pity count draws since the pool's last pity-tier card; the
-- valid range shrinks from 0–9 to 0–4. A count above 4 is capped at 4, so that user's next draw
-- in the pool is a pity draw (closer to the guarantee than before, never further). Rows at 0–4
-- are untouched. gacha_history is not rewritten.

UPDATE user_stats
SET
  normal_pity = MIN(normal_pity, 4),
  golden_pity = MIN(golden_pity, 4)
WHERE normal_pity > 4 OR golden_pity > 4;
