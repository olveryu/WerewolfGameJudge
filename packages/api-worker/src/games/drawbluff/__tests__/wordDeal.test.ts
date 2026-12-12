import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';

import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { dealDrawbluffWords, recordDrawbluffWordSeen } from '../wordDeal';

const userId = 'drawbluff-word-test-user';

beforeEach(async () => {
  await env.DB.exec('DELETE FROM drawbluff_words');
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
  await env.DB.prepare('INSERT INTO users (id) VALUES (?)').bind(userId).run();
});

async function seed() {
  for (const [index, word] of ['猫', '狗', '鸟', '鱼', '兔'].entries()) {
    await env.DB.prepare(
      "INSERT INTO drawbluff_words (id, word, category, status, created_at) VALUES (?, ?, 'animals', 'active', datetime('now'))",
    )
      .bind(`drawbluff-test-${index}`, word)
      .run();
  }
}

it('deals the requested number of distinct active words, excluding this game’s used words', async () => {
  await seed();
  await env.DB.prepare(
    "UPDATE drawbluff_words SET status = 'disabled', disabled_at = datetime('now') WHERE word = ?",
  )
    .bind('兔')
    .run();
  const words = await dealDrawbluffWords({
    db: env.DB,
    participantUserIds: [userId],
    usedWords: ['猫'],
    count: 3,
    includesAdultWords: false,
  });
  expect([...words].sort()).toEqual(['狗', '鸟', '鱼'].sort());
  expect(
    await env.DB.prepare("SELECT seen FROM word_seen WHERE user_id = ? AND pool = 'drawbluff'")
      .bind(userId)
      .first(),
  ).toBeNull();
});

it('fails instead of starting with a partial word deal', async () => {
  await seed();
  await expect(
    dealDrawbluffWords({
      db: env.DB,
      participantUserIds: [userId],
      usedWords: ['猫', '狗'],
      count: 4,
      includesAdultWords: false,
    }),
  ).rejects.toThrow('cannot supply 4 distinct unused prompts');
});

it('records each revealed word once for its participants', async () => {
  await seed();
  await recordDrawbluffWordSeen({ db: env.DB, word: '猫', participantUserIds: [userId] });
  await recordDrawbluffWordSeen({ db: env.DB, word: '猫', participantUserIds: [userId] });
  const ordinal = await env.DB.prepare(
    "SELECT draw_ordinal FROM drawbluff_words WHERE word = '猫'",
  ).first<number>('draw_ordinal');
  const seen = await env.DB.prepare(
    "SELECT seen FROM word_seen WHERE user_id = ? AND pool = 'drawbluff'",
  )
    .bind(userId)
    .first<string>('seen');
  expect(seen).toBe(`,${ordinal},`);
});

it('prefers unseen words and fills remaining choices with played words', async () => {
  await seed();
  for (const word of ['猫', '狗', '鸟', '鱼']) {
    await recordDrawbluffWordSeen({ db: env.DB, word, participantUserIds: [userId] });
  }
  const choices = await dealDrawbluffWords({
    db: env.DB,
    participantUserIds: [userId],
    usedWords: [],
    count: 3,
    includesAdultWords: false,
  });
  expect(choices[0]).toBe('兔');
  expect(choices).toHaveLength(3);
  expect(new Set(choices).size).toBe(3);
});

it('keeps the draw read budget bounded as inventory grows', async () => {
  const measure = async (size: number) => {
    await env.DB.exec('DELETE FROM drawbluff_words');
    await env.DB.prepare(
      `WITH RECURSIVE counter(position) AS (
        SELECT 1 UNION ALL SELECT position + 1 FROM counter WHERE position < ?)
       INSERT INTO drawbluff_words (id, word, category, status, created_at)
       SELECT 'budget-' || position, '题' || position, 'animals', 'active', datetime('now') FROM counter`,
    )
      .bind(size)
      .run();
    const counting = createRowCountingDb(env.DB);
    await dealDrawbluffWords({
      db: counting.db,
      participantUserIds: [userId],
      usedWords: [],
      count: 15,
      includesAdultWords: false,
    });
    return { ...counting.counts };
  };
  const small = await measure(30);
  const large = await measure(600);
  expect(large).toEqual(small);
  expect(large.rowsRead).toBeLessThanOrEqual(36);
  expect(large.rowsWritten).toBe(0);
});

async function withAdultCategory<T>(
  game: string,
  category: string,
  run: () => Promise<T>,
): Promise<T> {
  await env.DB.prepare('UPDATE word_categories SET is_adult = 1 WHERE game = ? AND id = ?')
    .bind(game, category)
    .run();
  try {
    return await run();
  } finally {
    await env.DB.prepare('UPDATE word_categories SET is_adult = 0 WHERE game = ? AND id = ?')
      .bind(game, category)
      .run();
  }
}

it('deals adult-category words only while the room allows them', async () => {
  await seed();
  await env.DB.prepare(
    "INSERT INTO drawbluff_words (id, word, category, status, created_at) VALUES ('drawbluff-adult', '成人词', 'otherTestCategory', 'active', datetime('now'))",
  ).run();
  await withAdultCategory('drawbluff', 'otherTestCategory', async () => {
    const off = await dealDrawbluffWords({
      db: env.DB,
      participantUserIds: [userId],
      usedWords: [],
      count: 5,
      includesAdultWords: false,
    });
    expect([...off].sort()).toEqual(['猫', '狗', '鸟', '鱼', '兔'].sort());
    const on = await dealDrawbluffWords({
      db: env.DB,
      participantUserIds: [userId],
      usedWords: [],
      count: 6,
      includesAdultWords: true,
    });
    expect(on).toContain('成人词');
  });
});
