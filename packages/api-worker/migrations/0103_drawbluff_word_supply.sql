INSERT INTO word_games (game) VALUES ('drawbluff');

INSERT INTO word_categories (game, id, name, sort_order) VALUES
  ('drawbluff', 'animals', '动物', 0),
  ('drawbluff', 'food', '食物', 1),
  ('drawbluff', 'dailyObjects', '日用品', 2),
  ('drawbluff', 'people', '人物身份', 3),
  ('drawbluff', 'internetMemes', '网络梗', 4),
  ('drawbluff', 'actionComedy', '动作喜剧', 5),
  ('drawbluff', 'awkwardMoments', '尴尬瞬间', 6),
  ('drawbluff', 'adultLife', '成年生活', 7);

CREATE TABLE drawbluff_words (
  id TEXT PRIMARY KEY NOT NULL,
  word TEXT NOT NULL UNIQUE CHECK (length(trim(word)) > 0),
  category TEXT NOT NULL,
  game TEXT NOT NULL GENERATED ALWAYS AS ('drawbluff') VIRTUAL,
  status TEXT NOT NULL CHECK (status IN ('active', 'disabled')),
  created_at TEXT NOT NULL,
  disabled_at TEXT,
  draw_ordinal INTEGER,
  CHECK (
    (status = 'active' AND disabled_at IS NULL) OR
    (status = 'disabled' AND disabled_at IS NOT NULL)
  ),
  FOREIGN KEY (game, category) REFERENCES word_categories(game, id)
);

CREATE UNIQUE INDEX idx_drawbluff_words_draw_ordinal ON drawbluff_words(draw_ordinal);
CREATE INDEX idx_drawbluff_words_category_status ON drawbluff_words(category, status);
CREATE INDEX idx_drawbluff_words_category_history ON drawbluff_words(category, created_at DESC, word);

CREATE TABLE drawbluff_word_packs (
  id TEXT PRIMARY KEY NOT NULL,
  category TEXT NOT NULL,
  game TEXT NOT NULL GENERATED ALWAYS AS ('drawbluff') VIRTUAL,
  request_token TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('reserved', 'published', 'failed')),
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  review_version TEXT NOT NULL,
  generation_json TEXT CHECK (generation_json IS NULL OR json_valid(generation_json)),
  candidates_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(candidates_json)),
  reviews_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(reviews_json)),
  failure_reason TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (game, category) REFERENCES word_categories(game, id)
);
CREATE INDEX idx_drawbluff_word_packs_created ON drawbluff_word_packs(created_at);
CREATE INDEX idx_drawbluff_word_packs_category ON drawbluff_word_packs(category);

INSERT INTO word_draw_index (pool, members) VALUES ('drawbluff', ',');
INSERT INTO word_draw_ordinals (pool, last_ordinal) VALUES ('drawbluff', 0);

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
