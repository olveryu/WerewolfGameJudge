-- Four players each receive three distinct choices.
WITH prompts(word) AS (
  VALUES ('企鹅'), ('海豹'), ('长颈鹿'), ('小熊猫'), ('斑马'), ('袋鼠'),
         ('松鼠'), ('海豚'), ('骆驼'), ('刺猬'), ('蜗牛'), ('啄木鸟')
)
INSERT OR IGNORE INTO drawbluff_words (id, word, category, status, created_at)
SELECT 'drawbluff-e2e-' || word, word, 'animals', 'active', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM prompts;
