-- DrawGuess e2e word pool fixture: 20 seed words (all active)
-- Words follow the product rule (2–8 simplified characters): the pinyin hint is derived from the
-- word when it is dealt, so a word outside the rule fails the deal.
INSERT INTO drawguess_words (id, word, category, difficulty, status, created_at, disabled_at) VALUES
  ('e2e-dg-0', '苹果', 'food', 'easy', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-1', '香蕉', 'food', 'easy', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-2', '小猫', 'animals', 'easy', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-3', '小狗', 'animals', 'easy', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-4', '太阳', 'nature', 'easy', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-5', '月亮', 'nature', 'easy', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-6', '汽车', 'vehicles', 'easy', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-7', '飞机', 'vehicles', 'easy', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-8', '雨伞', 'dailyObjects', 'easy', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-9', '眼镜', 'dailyObjects', 'easy', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-10', '大象', 'animals', 'medium', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-11', '长颈鹿', 'animals', 'medium', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-12', '汉堡包', 'food', 'medium', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-13', '自行车', 'vehicles', 'medium', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-14', '洗衣机', 'electronics', 'medium', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-15', '圣诞树', 'festivals', 'medium', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-16', '变色龙', 'animals', 'hard', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-17', '埃菲尔铁塔', 'landmarks', 'hard', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-18', '潜水艇', 'vehicles', 'hard', 'active', '2026-10-04T00:00:00.000Z', NULL),
  ('e2e-dg-19', '显微镜', 'tools', 'hard', 'active', '2026-10-04T00:00:00.000Z', NULL)
ON CONFLICT DO NOTHING;
