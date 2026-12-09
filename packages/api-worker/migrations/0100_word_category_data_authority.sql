-- Word categories become data: from here on word_categories is the single authority for which
-- categories exist, their names and their order. Code keeps only the id and name shape rules
-- (the 0095 CHECKs); categories are created, renamed, reordered, merged and deleted through the
-- admin API, never by a migration. Categories only organize the library for the admin: no game
-- draws by category, so every pool is drawn whole.
--
-- 1. fib_word_searches: each fibking category's search queries, moved out of code. The id is the
--    former append-only array index, so historical fib_word_packs.search_index values keep
--    pointing at the same query; fib_word_packs.search_index now references it. A query is
--    append-only: its id and text never change (a trigger aborts such an UPDATE) and a
--    referenced row cannot be deleted (the foreign key); only its category moves on a merge.
-- 2. word_category_changes: audit rows for admin category operations, which rewrite history
--    (merging moves packs and submissions to another category). A submission under review keeps
--    its category: a trigger aborts an UPDATE that changes it, so the review always judges the
--    content it was handed, whichever moment the move reads at.
-- 3. Undercover no longer draws by category, so each pool keeps only its 'all' row of
--    word_draw_index; the per-category Undercover rows are deleted. The two word_categories
--    triggers that created and removed those rows are dropped, and every draw trigger is
--    recreated without the partition filter; the Undercover update trigger no longer fires on a
--    category change, which leaves the pool unchanged. 0101 then drops the partition_key column.
-- 4. undercover_round_word_selections drops category: a dealt pair is shown without one.
-- Every foreign-key descendant of a rebuilt parent is rebuilt in this file:
--   fib_word_packs ← fib_word_provider_requests (NO ACTION)
-- No trigger references the rebuilt tables. Explicit column lists throughout (generated columns
-- are never copied).

PRAGMA defer_foreign_keys = true;

CREATE TABLE fib_word_searches (
  id INTEGER PRIMARY KEY CHECK (id >= 0),
  category TEXT NOT NULL,
  game TEXT NOT NULL GENERATED ALWAYS AS ('fibking') VIRTUAL,
  query TEXT NOT NULL CHECK (typeof(query) = 'text' AND length(trim(query)) > 0),
  created_at TEXT NOT NULL,
  FOREIGN KEY (game, category) REFERENCES word_categories(game, id)
);

INSERT INTO fib_word_searches (id, category, query, created_at) VALUES
  (0, 'customs', '中国古代婚礼习俗 仪式名称 撒帐 障车 青庐 含义', '2026-12-08T00:00:00.000Z'),
  (1, 'games', '宋代市井娱乐 关扑 合生 商业游戏 含义', '2026-12-08T00:00:00.000Z'),
  (2, 'science', '现代食品科学 添加剂 工艺 名词 解释', '2026-12-08T00:00:00.000Z'),
  (3, 'utensils', '古代饮食器具 酒器 茶具 别称 用途 博物馆', '2026-12-08T00:00:00.000Z'),
  (4, 'dialect', '北方方言 词汇 特殊含义 名称 由来', '2026-12-08T00:00:00.000Z'),
  (5, 'food', '传统小吃 制作工艺 技法 名称 由来', '2026-12-08T00:00:00.000Z'),
  (6, 'textiles', '传统纺织 缫丝 织染 工艺 名词 解释', '2026-12-08T00:00:00.000Z'),
  (7, 'occupations', '服务行业 黑话 行话 理发 酒店 术语 解释', '2026-12-08T00:00:00.000Z'),
  (8, 'internet', '2000年代 网络流行语 过时 论坛 术语 含义', '2026-12-08T00:00:00.000Z'),
  (9, 'law', '刑法 冷门罪名 概念 名称 解释', '2026-12-08T00:00:00.000Z'),
  (10, 'clothing', '古代服饰 配件 衣冠 制度 名称 含义', '2026-12-08T00:00:00.000Z'),
  (11, 'plants', '药用植物 冷门品种 别名 功效', '2026-12-08T00:00:00.000Z'),
  (12, 'drinks', '古代茶文化 制茶 饮茶 术语 含义', '2026-12-08T00:00:00.000Z'),
  (13, 'games', '古代酒令 投壶 射覆 棋具 游戏 规则 名称', '2026-12-08T00:00:00.000Z'),
  (14, 'plants', '观赏植物 罕见品种 名称 由来', '2026-12-08T00:00:00.000Z'),
  (15, 'medicine', '中医 术语 体质 经络 名称 解释', '2026-12-08T00:00:00.000Z'),
  (16, 'sports', '体育 冷门规则 术语 名称 解释', '2026-12-08T00:00:00.000Z'),
  (17, 'internet', '早期论坛 斑竹 灌水 拍砖 黑话 解释', '2026-12-08T00:00:00.000Z'),
  (18, 'theatre', '宋代城市生活 瓦舍 勾栏 娱乐 名称 含义', '2026-12-08T00:00:00.000Z'),
  (19, 'crafts', '中国传统手工艺 冷知识 专有名词 解释', '2026-12-08T00:00:00.000Z'),
  (20, 'plants', '植物学名词 形态 术语 解释', '2026-12-08T00:00:00.000Z'),
  (21, 'games', '传统民间游戏 名称 规则 由来', '2026-12-08T00:00:00.000Z'),
  (22, 'music', '乐理 术语 概念 名称 解释', '2026-12-08T00:00:00.000Z'),
  (23, 'science', '冷门物理概念 名称 含义 科普', '2026-12-08T00:00:00.000Z'),
  (24, 'music', '古代乐器 部件 演奏 术语 名称 含义', '2026-12-08T00:00:00.000Z'),
  (25, 'theatre', '中国皮影木偶戏 行话 名称 含义', '2026-12-08T00:00:00.000Z'),
  (26, 'internet', '火星文 非主流 文化 名词 由来', '2026-12-08T00:00:00.000Z'),
  (27, 'earth', '考古 发掘 术语 名称 解释', '2026-12-08T00:00:00.000Z'),
  (28, 'animals', '动物 冷门品种 行为 名词 解释', '2026-12-08T00:00:00.000Z'),
  (29, 'science', '化学 日常物质 专业名称 含义', '2026-12-08T00:00:00.000Z'),
  (30, 'law', '法律 冷门术语 概念 名称 解释', '2026-12-08T00:00:00.000Z'),
  (31, 'occupations', '现代职业 黑话 行话 厨师 工地 术语 解释', '2026-12-08T00:00:00.000Z'),
  (32, 'animals', '生物 冷门现象 名词 解释', '2026-12-08T00:00:00.000Z'),
  (33, 'dialect', '方言 词汇 特殊含义 各地 名称 由来', '2026-12-08T00:00:00.000Z'),
  (34, 'festivals', '中国节令民俗 罕见习俗 名称 含义', '2026-12-08T00:00:00.000Z'),
  (35, 'internet', '二次元 亚文化 术语 黑话 含义', '2026-12-08T00:00:00.000Z'),
  (36, 'customs', '中国古代人生礼仪 诞生 冠礼 婚丧 名称 含义', '2026-12-08T00:00:00.000Z'),
  (37, 'clothing', '现代服饰 时尚 术语 名称 解释', '2026-12-08T00:00:00.000Z'),
  (38, 'astronomy', '现代天文 观测 术语 名称 含义', '2026-12-08T00:00:00.000Z'),
  (39, 'education', '古代科举 考场 制度 行话 名称 含义', '2026-12-08T00:00:00.000Z'),
  (40, 'education', '古代学校 书院 教学 称谓 名词 含义', '2026-12-08T00:00:00.000Z'),
  (41, 'earth', '矿物 罕见品种 名称 产地 特征', '2026-12-08T00:00:00.000Z'),
  (42, 'sports', '武术 太极 术语 招式 名称 含义', '2026-12-08T00:00:00.000Z'),
  (43, 'utensils', '中国古代计时器物 漏刻 日晷 部件 名称', '2026-12-08T00:00:00.000Z'),
  (44, 'games', '电竞 游戏圈 行话 术语 解释', '2026-12-08T00:00:00.000Z'),
  (45, 'food', '古代饮食 菜肴 点心 旧称 名称 由来', '2026-12-08T00:00:00.000Z'),
  (46, 'food', '宋代饮食 冷知识 食物 名称 含义', '2026-12-08T00:00:00.000Z'),
  (47, 'astronomy', '气象 冷门现象 名词 解释', '2026-12-08T00:00:00.000Z'),
  (48, 'food', '中国地方饮食 传统食品 奇特名称 由来', '2026-12-08T00:00:00.000Z'),
  (49, 'agriculture', '中国古代农具 灌溉器物 名称 用途', '2026-12-08T00:00:00.000Z'),
  (50, 'agriculture', '传统渔业 捕鱼器具 渔民 行话 解释', '2026-12-08T00:00:00.000Z'),
  (51, 'mining', '中国古代盐业 井盐 制盐 工艺术语 含义', '2026-12-08T00:00:00.000Z'),
  (52, 'mining', '传统矿业 冶铁 铸造 工艺术语 含义', '2026-12-08T00:00:00.000Z'),
  (53, 'currency', '古代货币 金银 冶铸 钱币 术语 解释', '2026-12-08T00:00:00.000Z'),
  (54, 'transport', '古代商旅 客栈 交通 行话 含义', '2026-12-08T00:00:00.000Z'),
  (55, 'games', '古代围棋 象棋 棋具 术语 掌故 含义', '2026-12-08T00:00:00.000Z'),
  (56, 'crafts', '中国传统风筝 制作 构件 名称 含义', '2026-12-08T00:00:00.000Z'),
  (57, 'crafts', '中国传统灯彩 灯笼 制作 工艺术语 含义', '2026-12-08T00:00:00.000Z'),
  (58, 'textiles', '中国传统刺绣 针法 名称 含义', '2026-12-08T00:00:00.000Z'),
  (59, 'crafts', '中国传统制扇 工艺 扇具 名称 含义', '2026-12-08T00:00:00.000Z'),
  (60, 'crafts', '中国传统木工 榫卯 行话 名称 用途', '2026-12-08T00:00:00.000Z'),
  (61, 'crafts', '古代石雕 石作 工艺 术语 名称 含义', '2026-12-08T00:00:00.000Z'),
  (62, 'crafts', '中国传统花艺 插花 术语 名称 含义', '2026-12-08T00:00:00.000Z'),
  (63, 'painting', '古代绘画 装裱 技法 名词 解释', '2026-12-08T00:00:00.000Z'),
  (64, 'painting', '中国书法 笔法 章法 术语 含义', '2026-12-08T00:00:00.000Z'),
  (65, 'textiles', '中国民间剪纸 年画 印染 工艺 名称 含义', '2026-12-08T00:00:00.000Z'),
  (66, 'games', '电竞游戏 黑话 术语 名称 含义', '2026-12-08T00:00:00.000Z'),
  (67, 'internet', '网络直播 弹幕 流行语 含义 出处', '2026-12-08T00:00:00.000Z'),
  (68, 'internet', '饭圈追星 黑话 暗语 含义', '2026-12-08T00:00:00.000Z'),
  (69, 'law', '法律 拉丁法谚 术语 名称 含义', '2026-12-08T00:00:00.000Z'),
  (70, 'trade', '金融证券 交易术语 行话 含义', '2026-12-08T00:00:00.000Z'),
  (71, 'occupations', '影视剧组 拍摄制作 行话 术语 含义', '2026-12-08T00:00:00.000Z'),
  (72, 'dialect', '粤语俚语 生僻词汇 含义 用法', '2026-12-08T00:00:00.000Z'),
  (73, 'dialect', '吴语方言 土语 生僻词 含义', '2026-12-08T00:00:00.000Z'),
  (74, 'sports', '传统武术 招式 功法 名称 含义', '2026-12-08T00:00:00.000Z'),
  (75, 'sports', '武术器械 拳种流派 术语 名称 解释', '2026-12-08T00:00:00.000Z'),
  (76, 'literature', '语言学 语音语法 术语 名称 解释', '2026-12-08T00:00:00.000Z'),
  (77, 'literature', '文字训诂 音韵学 术语 名称 含义', '2026-12-08T00:00:00.000Z'),
  (78, 'buildings', '中国古建筑 斗拱 檐角 构件 名称 用途', '2026-12-08T00:00:00.000Z'),
  (79, 'buildings', '传统民居 营造 门窗 梁架 术语 含义', '2026-12-08T00:00:00.000Z'),
  (80, 'festivals', '中国传统节日 节令 祭祀 习俗 名称 由来', '2026-12-08T00:00:00.000Z'),
  (81, 'drinks', '中国传统酿酒 酒曲 发酵 工艺 术语 名称', '2026-12-08T00:00:00.000Z'),
  (82, 'medicine', '传统中医 药方 炮制 药材 术语 名称 含义', '2026-12-08T00:00:00.000Z'),
  (83, 'currency', '古代钱币 铜钱 货币 重量 单位 名称 含义', '2026-12-08T00:00:00.000Z'),
  (84, 'transport', '古代舟车 驿站 行旅 交通 器具 术语 名称', '2026-12-08T00:00:00.000Z'),
  (85, 'trade', '古代商业 账簿 票号 交易 行话 名称 含义', '2026-12-08T00:00:00.000Z'),
  (86, 'courtship', '中国古代婚恋 纳采 相亲 婚书 习俗 术语 含义', '2026-12-08T00:00:00.000Z'),
  (87, 'courtship', '传统婚嫁 媒人 定亲 迎亲 礼俗 名称 由来', '2026-12-08T00:00:00.000Z'),
  (88, 'emotions', '古代情感词语 相思 别离 称谓 典故 含义', '2026-12-08T00:00:00.000Z'),
  (89, 'emotions', '民间爱情歌谣 情感表达 方言 词语 解释', '2026-12-08T00:00:00.000Z'),
  (90, 'drinkingCustoms', '古代酒令 行令 宴饮 术语 名称 规则', '2026-12-08T00:00:00.000Z'),
  (91, 'drinkingCustoms', '传统酒俗 劝酒 宴席 饮酒礼仪 词语 解释', '2026-12-08T00:00:00.000Z'),
  (92, 'partyGames', '古代宴会 游戏 射覆 猜谜 术语 名称 含义', '2026-12-08T00:00:00.000Z'),
  (93, 'partyGames', '民间聚会 酒令 猜拳 博戏 游戏名称 玩法', '2026-12-08T00:00:00.000Z'),
  (94, 'jianghu', '民间艺人 江湖行话 演出 称谓 术语 含义', '2026-12-08T00:00:00.000Z'),
  (95, 'jianghu', '传统戏班 走江湖 旧时行话 称谓 名称 解释', '2026-12-08T00:00:00.000Z'),
  (96, 'stageProps', '传统戏曲 舞台 砌末 道具 名称 用途', '2026-12-08T00:00:00.000Z'),
  (97, 'stageProps', '戏曲表演 虚拟道具 马鞭 舞台用品 名称 含义', '2026-12-08T00:00:00.000Z'),
  (98, 'theatricalTricks', '传统戏曲 舞台 变脸 特技 术语 名称 解释', '2026-12-08T00:00:00.000Z'),
  (99, 'theatricalTricks', '古代戏台 机关 换景 舞台效果 行话 名称 含义', '2026-12-08T00:00:00.000Z'),
  (100, 'detective', '中国古代公案小说 断案 推理 术语 名称 解释', '2026-12-08T00:00:00.000Z'),
  (101, 'detective', '侦探小说 叙事 线索 诡计 术语 名称 含义', '2026-12-08T00:00:00.000Z'),
  (102, 'socialEtiquette', '中国古代社交礼仪 作揖 拜会 称谓 名称 含义', '2026-12-08T00:00:00.000Z'),
  (103, 'socialEtiquette', '旧时待客 宴席 礼节 礼仪 术语 名称 解释', '2026-12-08T00:00:00.000Z'),
  (104, 'urbanSlang', '老北京 市井 俚语 行话 词语 含义 由来', '2026-12-08T00:00:00.000Z'),
  (105, 'urbanSlang', '旧上海 市井 俗语 社交 称谓 词语 解释', '2026-12-08T00:00:00.000Z');

CREATE INDEX idx_fib_word_searches_category ON fib_word_searches(category);

CREATE TRIGGER fib_word_searches_append_only
BEFORE UPDATE OF id, query ON fib_word_searches
WHEN NEW.id IS NOT OLD.id OR NEW.query IS NOT OLD.query
BEGIN
  SELECT RAISE(ABORT, 'fib_word_searches id and query are append-only');
END;

CREATE TABLE word_category_changes (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL REFERENCES word_games(game),
  operation TEXT NOT NULL CHECK (operation IN (
    'create', 'rename', 'reorder', 'moveWords', 'movePacks', 'mergeSubmissions', 'merge',
    'delete', 'addSearch'
  )),
  -- NULL only for reorder, which touches the whole list.
  category TEXT,
  target_category TEXT,
  detail_json TEXT NOT NULL CHECK (json_valid(detail_json)),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_word_category_changes_game_created ON word_category_changes(game, created_at);

CREATE TRIGGER word_submission_items_review_keeps_category
BEFORE UPDATE OF category ON word_submission_items
WHEN OLD.status = 'reviewing' AND NEW.category IS NOT OLD.category
BEGIN
  SELECT RAISE(ABORT, 'word_submission_items under review keep their category: ' || OLD.id);
END;

CREATE TABLE fib_word_packs_next (
  id TEXT PRIMARY KEY,
  month_id TEXT NOT NULL REFERENCES fib_word_supply_months(id),
  request_token TEXT NOT NULL,
  category TEXT NOT NULL,
  game TEXT NOT NULL GENERATED ALWAYS AS ('fibking') VIRTUAL,
  status TEXT NOT NULL CHECK (status IN ('reserved', 'published', 'failed')),
  source_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  published_at TEXT,
  outcome TEXT CHECK (outcome IN ('noCandidates', 'allRejected', 'reviewed')),
  search_index INTEGER REFERENCES fib_word_searches(id),
  search_selected_at TEXT,
  FOREIGN KEY (game, category) REFERENCES word_categories(game, id)
);

CREATE TABLE fib_word_provider_requests_next (
  pack_id TEXT NOT NULL REFERENCES fib_word_packs_next(id),
  operation TEXT NOT NULL,
  PRIMARY KEY (pack_id, operation)
);

INSERT INTO fib_word_packs_next (id, month_id, request_token, category, status, source_json, created_at, published_at, outcome, search_index, search_selected_at) SELECT id, month_id, request_token, category, status, source_json, created_at, published_at, outcome, search_index, search_selected_at FROM fib_word_packs;

INSERT INTO fib_word_provider_requests_next (pack_id, operation) SELECT pack_id, operation FROM fib_word_provider_requests;

DROP TABLE fib_word_provider_requests;

DROP TABLE fib_word_packs;

ALTER TABLE fib_word_packs_next RENAME TO fib_word_packs;

ALTER TABLE fib_word_provider_requests_next RENAME TO fib_word_provider_requests;

CREATE INDEX idx_fib_word_packs_category_created
  ON fib_word_packs(category, search_selected_at);

CREATE INDEX idx_fib_word_packs_month ON fib_word_packs(month_id);

DROP TRIGGER word_categories_undercover_partition_insert;
DROP TRIGGER word_categories_undercover_partition_delete;
DROP TRIGGER drawguess_words_draw_delete;
DROP TRIGGER drawguess_words_draw_insert;
DROP TRIGGER drawguess_words_draw_update;
DROP TRIGGER fib_word_sequence_draw_delete;
DROP TRIGGER fib_word_sequence_draw_insert;
DROP TRIGGER fib_words_draw_delete;
DROP TRIGGER fib_words_draw_insert;
DROP TRIGGER fib_words_draw_update;
DROP TRIGGER undercover_word_pairs_draw_delete;
DROP TRIGGER undercover_word_pairs_draw_insert;
DROP TRIGGER undercover_word_pairs_draw_update;

DELETE FROM word_draw_index WHERE partition_key <> 'all';

CREATE TRIGGER drawguess_words_draw_delete
AFTER DELETE ON drawguess_words
WHEN OLD.draw_ordinal IS NOT NULL
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'drawguess';
END;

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

CREATE TRIGGER fib_word_sequence_draw_delete
AFTER DELETE ON fib_word_sequence
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.id || ',', ',')
  WHERE pool = 'fibking';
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

CREATE TRIGGER fib_words_draw_delete
AFTER DELETE ON fib_words
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || (SELECT id FROM fib_word_sequence WHERE word = OLD.word) || ',', ',')
  WHERE pool = 'fibking'
    AND EXISTS (SELECT 1 FROM fib_word_sequence WHERE word = OLD.word);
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

CREATE TRIGGER undercover_word_pairs_draw_delete
AFTER DELETE ON undercover_word_pairs
WHEN OLD.draw_ordinal IS NOT NULL
BEGIN
  UPDATE word_draw_index
  SET members = replace(members, ',' || OLD.draw_ordinal || ',', ',')
  WHERE pool = 'undercover';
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

ALTER TABLE undercover_round_word_selections DROP COLUMN category;
