/** Real D1 contracts for Decrypto keyword allocation through the shared word draw. */

import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

import { getOrCreateDecryptoWordSelection, type SelectDecryptoWordsInput } from '../wordSelection';

const PLAYER = 'decrypto-player-1';
const OTHER_PLAYER = 'decrypto-player-2';
const NOW = '2026-12-11T00:00:00.000Z';

function input(
  gameSequence = 1,
  requestId = `request-${gameSequence}`,
  participantUserIds: readonly string[] = [PLAYER, OTHER_PLAYER],
): SelectDecryptoWordsInput {
  return {
    db: env.DB,
    roomIdentity: { roomId: 'decrypto-room', roomCode: '2468', creationId: 'decrypto-creation' },
    effect: {
      type: 'decrypto.words.select',
      payload: { requestId, gameSequence, participantUserIds: [...participantUserIds] },
    },
    includesAdultWords: false,
  };
}

async function seedWords(count: number): Promise<void> {
  await env.DB.prepare(
    `WITH RECURSIVE counter(position) AS (
       SELECT 1 UNION ALL SELECT position + 1 FROM counter WHERE position < ?)
     INSERT INTO decrypto_words (id, word, category, status, created_at)
     SELECT 'word-' || position, '词' || position,
       (SELECT id FROM word_categories WHERE game = 'decrypto' ORDER BY sort_order LIMIT 1),
       'active', ?
     FROM counter`,
  )
    .bind(count, NOW)
    .run();
}

async function seenWords(userId: string): Promise<string[]> {
  const row = await env.DB.prepare(
    `SELECT seen FROM word_seen WHERE user_id = ? AND pool = 'decrypto'`,
  )
    .bind(userId)
    .first<{ seen: string }>();
  if (row === null) return [];
  const ordinals = row.seen.split(',').filter((token) => token.length > 0);
  const words = await env.DB.prepare(
    `SELECT word FROM decrypto_words WHERE draw_ordinal IN (${ordinals.map(() => '?').join(', ')})`,
  )
    .bind(...ordinals.map(Number))
    .all<{ word: string }>();
  return words.results.map((word) => word.word).sort();
}

async function snapshotCount(): Promise<unknown> {
  return (
    await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM decrypto_round_word_selections WHERE room_id = 'decrypto-room'",
    ).first()
  )?.count;
}

beforeEach(async () => {
  await env.DB.batch(
    [
      "DELETE FROM rooms WHERE id = 'decrypto-room'",
      'DELETE FROM decrypto_words',
      "DELETE FROM users WHERE id LIKE 'decrypto-player-%'",
    ].map((query) => env.DB.prepare(query)),
  );
  await env.DB.prepare('INSERT INTO users (id) VALUES (?), (?)').bind(PLAYER, OTHER_PLAYER).run();
  await env.DB.prepare(
    `INSERT INTO rooms (id, code, game_type, host_user_id, creation_id, config_json, status, created_at, updated_at)
     VALUES ('decrypto-room', '2468', 'decrypto', 'host', 'decrypto-creation', '{}', 'active', ?, ?)`,
  )
    .bind(NOW, NOW)
    .run();
});

describe('Decrypto word selection', () => {
  it('draws eight distinct keywords, four per team, and marks them seen for the table', async () => {
    await seedWords(12);
    const keywords = await getOrCreateDecryptoWordSelection(input());
    const drawn = [...keywords.blue, ...keywords.purple].sort();
    expect(keywords.blue).toHaveLength(4);
    expect(keywords.purple).toHaveLength(4);
    expect(new Set(drawn).size).toBe(8);
    expect(await seenWords(PLAYER)).toEqual(drawn);
    expect(await seenWords(OTHER_PLAYER)).toEqual(drawn);
  });

  it('replays the snapshot for a retried request even after its words retire', async () => {
    await seedWords(8);
    const first = await getOrCreateDecryptoWordSelection(input());
    await env.DB.prepare("UPDATE decrypto_words SET status = 'disabled'").run();
    expect(await getOrCreateDecryptoWordSelection(input())).toEqual(first);
    await expect(getOrCreateDecryptoWordSelection(input(1, 'other-request'))).rejects.toThrow(
      'identity conflict',
    );
  });

  it('prefers keywords the table has not seen and falls back to seen ones', async () => {
    await seedWords(16);
    const first = await getOrCreateDecryptoWordSelection(input(1));
    const second = await getOrCreateDecryptoWordSelection(input(2));
    const firstWords = new Set([...first.blue, ...first.purple]);
    expect([...second.blue, ...second.purple].some((word) => firstWords.has(word))).toBe(false);
    // Every word is now seen; a third game still deals eight instead of failing.
    const third = await getOrCreateDecryptoWordSelection(input(3));
    expect(new Set([...third.blue, ...third.purple]).size).toBe(8);
  });

  it('fails before writing anything when fewer than eight keywords are drawable', async () => {
    await seedWords(5);
    await expect(getOrCreateDecryptoWordSelection(input())).rejects.toThrow(
      'Decrypto requires at least eight active keywords: drew 5',
    );
    expect(await snapshotCount()).toBe(0);
    expect(await seenWords(PLAYER)).toEqual([]);
  });

  it('reports an empty pool with its size', async () => {
    await expect(getOrCreateDecryptoWordSelection(input())).rejects.toThrow(
      'Decrypto requires at least eight active keywords: pool holds 0',
    );
    expect(await snapshotCount()).toBe(0);
  });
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

describe('getOrCreateDecryptoWordSelection adult words', () => {
  it('draws adult-category keywords only while the room allows them', async () => {
    await seedWords(8);
    const adultCategory = await env.DB.prepare(
      "SELECT id FROM word_categories WHERE game = 'decrypto' ORDER BY sort_order LIMIT 1 OFFSET 1",
    ).first<{ id: string }>();
    if (adultCategory === null) throw new Error('Need two decrypto categories');
    await env.DB.prepare(
      `WITH RECURSIVE counter(position) AS (SELECT 1 UNION ALL SELECT position + 1 FROM counter WHERE position < 8)
       INSERT INTO decrypto_words (id, word, category, status, created_at)
       SELECT 'adult-' || position, '成人' || position, ?, 'active', ? FROM counter`,
    )
      .bind(adultCategory.id, NOW)
      .run();
    await withAdultCategory('decrypto', adultCategory.id, async () => {
      const off = await getOrCreateDecryptoWordSelection(input(1));
      expect([...off.blue, ...off.purple].some((word) => word.startsWith('成人'))).toBe(false);
      // The general words are now seen; the unseen-first draw takes the adult ones when allowed.
      const on = await getOrCreateDecryptoWordSelection({ ...input(2), includesAdultWords: true });
      expect([...on.blue, ...on.purple].every((word) => word.startsWith('成人'))).toBe(true);
    });
  });
});
