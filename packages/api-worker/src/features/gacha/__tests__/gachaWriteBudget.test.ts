/** Write budget: a gacha open or exchange writes one user_stats row; a replay writes none. */

import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';

import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { createDb } from '../../../db';
import { runGachaMutation } from '../gachaMutation';

const USER_ID = 'gacha-write-budget-user';
const KEY = '00000000-0000-4000-8000-0000000000b1';

beforeEach(async () => {
  await env.DB.exec('DELETE FROM user_stats;');
  await env.DB.exec('DELETE FROM users;');
  await env.DB.prepare(
    `INSERT INTO users (id, is_anonymous, created_at, updated_at)
     VALUES (?, 0, datetime('now'), datetime('now'))`,
  )
    .bind(USER_ID)
    .run();
  await env.DB.prepare(
    `INSERT INTO user_stats (user_id, normal_packs, shards, updated_at)
     VALUES (?, 2, 20, datetime('now'))`,
  )
    .bind(USER_ID)
    .run();
});

it('commits a mutation with one written row and replays it with none', async () => {
  const measured = createRowCountingDb(env.DB);
  const db = createDb(measured.db);
  const mutation = {
    userId: USER_ID,
    key: KEY,
    operation: 'open' as const,
    requestJson: JSON.stringify({ packType: 'normal' }),
    decodeResponse: (value: unknown) => value,
    plan: () => ({
      kind: 'apply' as const,
      delta: { normalPacks: -1, goldenPacks: 0, shards: 0, unlockedItems: '["avenger"]' },
      response: { opened: true },
    }),
  };

  await expect(runGachaMutation(db, mutation)).resolves.toMatchObject({ kind: 'committed' });
  expect(measured.counts.rowsWritten).toBe(1);

  measured.reset();
  await expect(runGachaMutation(db, mutation)).resolves.toEqual({
    kind: 'replay',
    response: { opened: true },
  });
  expect(measured.counts.rowsWritten).toBe(0);
});
