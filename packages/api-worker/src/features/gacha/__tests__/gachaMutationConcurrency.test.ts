/**
 * runGachaMutation against writes that land between its read and its conditional update. Each
 * interleaving is injected deterministically right before the mutation's UPDATE reaches D1.
 */

import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

import { createDb } from '../../../db';
import {
  type GachaMutationInput,
  MAX_GACHA_OCC_ATTEMPTS,
  runGachaMutation,
} from '../gachaMutation';

const USER_ID = 'gacha-concurrency-user';
const KEY = '00000000-0000-4000-8000-0000000000c1';
const OTHER_KEY = '00000000-0000-4000-8000-0000000000c2';

/**
 * A D1 binding that runs `interleave` (against the real binding) before each of the first
 * `times` statements updating user_stats, i.e. after the mutation read its snapshot.
 */
function interleavingDb(interleave: () => Promise<void>, times: number): D1Database {
  let remaining = times;
  const beforeUpdate = async (query: string): Promise<void> => {
    if (remaining === 0 || !query.trimStart().toLowerCase().startsWith('update "user_stats"')) {
      return;
    }
    remaining -= 1;
    await interleave();
  };
  const wrap = (statement: D1PreparedStatement, query: string): D1PreparedStatement => {
    function raw<T = unknown[]>(options: { columnNames: true }): Promise<[string[], ...T[]]>;
    function raw<T = unknown[]>(options?: { columnNames?: false }): Promise<T[]>;
    async function raw<T = unknown[]>(options?: {
      columnNames?: boolean;
    }): Promise<[string[], ...T[]] | T[]> {
      await beforeUpdate(query);
      return options?.columnNames === true
        ? statement.raw<T>({ columnNames: true })
        : statement.raw<T>();
    }
    return {
      bind: (...values) => wrap(statement.bind(...values), query),
      all: async () => {
        await beforeUpdate(query);
        return statement.all();
      },
      run: async () => {
        await beforeUpdate(query);
        return statement.run();
      },
      raw,
      first: async (column?: string) => {
        await beforeUpdate(query);
        return column === undefined ? statement.first() : statement.first(column);
      },
    };
  };
  return {
    prepare: (query) => wrap(env.DB.prepare(query), query),
    batch: (statements) => env.DB.batch(statements),
    exec: (query) => env.DB.exec(query),
    withSession: (constraint) => env.DB.withSession(constraint),
    dump: () => env.DB.dump(),
  };
}

/** Open one normal pack (a stand-in plan; the route's plans are exercised by the route tests). */
function openOne(key: string = KEY): GachaMutationInput<{ opened: string }> {
  return {
    userId: USER_ID,
    key,
    operation: 'open',
    requestJson: JSON.stringify({ packType: 'normal' }),
    decodeResponse: (value) => {
      if (typeof value !== 'object' || value === null || !('opened' in value)) {
        throw new Error('unexpected stored response');
      }
      return { opened: String(value.opened) };
    },
    plan: (stats) =>
      stats.normalPacks < 1
        ? { kind: 'rejected', reason: 'INSUFFICIENT_PACKS' }
        : {
            kind: 'apply',
            delta: {
              normalPacks: -1,
              goldenPacks: 0,
              shards: 0,
              unlockedItems: stats.unlockedItems,
            },
            response: { opened: key },
          },
  };
}

/** A versioned write elsewhere (settlement, admin grant, daily reward): one pack, version + 1. */
async function grantPackWithVersion(): Promise<void> {
  await env.DB.prepare(
    'UPDATE user_stats SET normal_packs = normal_packs + 1, version = version + 1 WHERE user_id = ?',
  )
    .bind(USER_ID)
    .run();
}

async function readStats(): Promise<{ normal_packs: number; version: number; last: unknown }> {
  const row = await env.DB.prepare(
    'SELECT normal_packs, version, last_gacha_mutation FROM user_stats WHERE user_id = ?',
  )
    .bind(USER_ID)
    .first<{ normal_packs: number; version: number; last_gacha_mutation: string | null }>();
  if (row === null) throw new Error(`Expected stats for ${USER_ID}`);
  return {
    normal_packs: row.normal_packs,
    version: row.version,
    last: row.last_gacha_mutation === null ? null : JSON.parse(row.last_gacha_mutation),
  };
}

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
    `INSERT INTO user_stats (user_id, normal_packs, updated_at) VALUES (?, 2, datetime('now'))`,
  )
    .bind(USER_ID)
    .run();
});

describe('runGachaMutation under interleaved writes', () => {
  it('retries after a versioned write and spends exactly one pack', async () => {
    const db = createDb(interleavingDb(grantPackWithVersion, 1));

    await expect(runGachaMutation(db, openOne())).resolves.toMatchObject({
      kind: 'committed',
      versionBefore: 1,
    });
    // 2 packs, +1 granted mid-flight, -1 opened.
    await expect(readStats()).resolves.toMatchObject({ normal_packs: 2, version: 2 });
  });

  it('gives up with exhausted after MAX_GACHA_OCC_ATTEMPTS lost races, writing nothing', async () => {
    const db = createDb(interleavingDb(grantPackWithVersion, MAX_GACHA_OCC_ATTEMPTS));

    await expect(runGachaMutation(db, openOne())).resolves.toEqual({ kind: 'exhausted' });
    await expect(readStats()).resolves.toEqual({
      normal_packs: 2 + MAX_GACHA_OCC_ATTEMPTS,
      version: MAX_GACHA_OCC_ATTEMPTS,
      last: null,
    });
  });

  it('replays when its same-key twin commits between the read and the update', async () => {
    const twin = async () => {
      await expect(runGachaMutation(createDb(env.DB), openOne())).resolves.toMatchObject({
        kind: 'committed',
      });
    };
    const db = createDb(interleavingDb(twin, 1));

    await expect(runGachaMutation(db, openOne())).resolves.toEqual({
      kind: 'replay',
      response: { opened: KEY },
    });
    await expect(readStats()).resolves.toMatchObject({ normal_packs: 1, version: 1 });
  });

  it('keeps an unversioned welcome-bonus grant through relative arithmetic', async () => {
    // grantWelcomeBonus adds packs without bumping version, so the update still matches.
    const welcomeBonus = async () => {
      await env.DB.prepare(
        'UPDATE user_stats SET normal_packs = normal_packs + 3 WHERE user_id = ?',
      )
        .bind(USER_ID)
        .run();
    };
    const db = createDb(interleavingDb(welcomeBonus, 1));

    await expect(runGachaMutation(db, openOne())).resolves.toMatchObject({ kind: 'committed' });
    await expect(readStats()).resolves.toMatchObject({ normal_packs: 4, version: 1 });
  });

  it('leaves the remembered mutation untouched when the plan rejects', async () => {
    const db = createDb(env.DB);
    await expect(runGachaMutation(db, openOne())).resolves.toMatchObject({ kind: 'committed' });
    await expect(runGachaMutation(db, openOne(OTHER_KEY))).resolves.toMatchObject({
      kind: 'committed',
    });
    const before = await readStats();

    await expect(
      runGachaMutation(db, openOne('00000000-0000-4000-8000-0000000000c3')),
    ).resolves.toEqual({ kind: 'rejected', reason: 'INSUFFICIENT_PACKS' });
    await expect(readStats()).resolves.toEqual(before);
    expect(before).toMatchObject({ normal_packs: 0, last: { key: OTHER_KEY } });
  });
});
