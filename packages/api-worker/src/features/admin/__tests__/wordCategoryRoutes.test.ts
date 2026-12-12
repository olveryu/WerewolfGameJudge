/**
 * HTTP surface of admin word-category management: status codes and bodies the admin UI decodes.
 * Operation semantics are covered against D1 in platform/wordSupply/__tests__/categories.test.ts.
 */
import { WORD_CATEGORY_MOVE_LIMIT } from '@game-judge/game-engine/product/wordSupply';
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { seedWordCategory } from '../../../../test/wordCategories';

const ADMIN_TOKEN = 'test-admin-token-do-not-use-in-production';

function call(method: string, path: string, body?: unknown, token: string | null = ADMIN_TOKEN) {
  return SELF.fetch(`https://test.local/admin/words${path}`, {
    method,
    headers: {
      ...(token === null ? {} : { 'X-Admin-Token': token }),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Statements adding one submission item of `category` under a throwaway agent and batch. */
function routeSubmission(
  id: string,
  identity: string,
  category: string,
  status: string,
  material: string,
): D1PreparedStatement[] {
  return [
    env.DB.prepare(
      `INSERT INTO word_submission_agents (id, name, description, games_json, status, daily_quota, pending_quota, created_at)
       VALUES ('route-agent', 'Muse', '', '["drawguess"]', 'active', 1000, 1000, datetime('now'))`,
    ),
    env.DB.prepare(
      `INSERT INTO word_submission_batches (id, agent_id, game, idempotency_key, request_hash, created_at)
       VALUES ('route-batch', 'route-agent', 'drawguess', 'route-key', 'route-hash', datetime('now'))`,
    ),
    env.DB.prepare(
      `INSERT INTO word_submission_items
       (id, batch_id, game, client_item_id, identity, content_hash, title, category, material_json, status)
       VALUES (?, 'route-batch', 'drawguess', ?, ?, 'h', ?, ?, ?, ?)`,
    ).bind(id, `client-${id}`, identity, identity, category, material, status),
  ];
}

async function dropRouteSubmissions(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM word_submission_items WHERE batch_id = 'route-batch'"),
    env.DB.prepare("DELETE FROM word_submission_batches WHERE id = 'route-batch'"),
    // The agent insert trigger writes a control event that references the agent.
    env.DB.prepare("DELETE FROM word_submission_control_events WHERE agent_id = 'route-agent'"),
    env.DB.prepare("DELETE FROM word_submission_agents WHERE id = 'route-agent'"),
  ]);
}

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM word_category_changes'),
    env.DB.prepare('DELETE FROM drawguess_words'),
    env.DB.prepare("DELETE FROM fib_word_packs WHERE id LIKE 'route-p%'"),
  ]);
});

describe('admin word category routes', () => {
  it('requires the admin token', async () => {
    expect((await call('GET', '/drawguess/categories', undefined, null)).status).toBe(401);
  });

  it('lists, creates and renames, with conflicts as 409', async () => {
    // Names are trimmed at the boundary.
    const created = await call('POST', '/drawguess/categories', { name: ' 路由新建 ' });
    expect(created.status).toBe(201);
    const { category } = await created.json<{ category: { id: string; name: string } }>();
    expect(category).toMatchObject({ name: '路由新建' });

    const list = await call('GET', '/drawguess/categories');
    expect(list.status).toBe(200);
    const { categories } = await list.json<{ categories: Array<{ id: string }> }>();
    expect(categories.at(-1)).toMatchObject({ id: category.id, activeWords: 0, searches: null });

    const taken = await call('POST', '/drawguess/categories', { name: '路由新建' });
    expect(taken.status).toBe(409);
    expect(await taken.json()).toEqual({ success: false, reason: 'CATEGORY_NAME_TAKEN' });

    const renamed = await call('PATCH', `/drawguess/categories/${category.id}`, {
      name: '路由改名',
    });
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toEqual({ category: { id: category.id, name: '路由改名' } });
  });

  it('switches a category audience and lists it, refusing unknown ids and loose bodies', async () => {
    const category = await seedWordCategory('drawguess', '路由成人');
    const marked = await call('PATCH', `/drawguess/categories/${category.id}/audience`, {
      isAdult: true,
    });
    expect(marked.status).toBe(200);
    expect(await marked.json()).toEqual({ category: { id: category.id, isAdult: true } });
    const list = await call('GET', '/drawguess/categories');
    const { categories } = await list.json<{ categories: Array<{ id: string }> }>();
    expect(categories.find(({ id }) => id === category.id)).toMatchObject({ isAdult: true });

    const missing = await call('PATCH', '/drawguess/categories/missingCategory/audience', {
      isAdult: true,
    });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ success: false, reason: 'CATEGORY_NOT_FOUND' });
    for (const body of [{ isAdult: 1 }, { isAdult: true, name: '多余' }, {}]) {
      const refused = await call('PATCH', `/drawguess/categories/${category.id}/audience`, body);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ success: false, reason: 'VALIDATION_ERROR' });
    }
  });

  it('maps domain failures to a status and a machine-readable reason', async () => {
    const missing = await call('PATCH', '/drawguess/categories/missingCategory', { name: '无' });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ success: false, reason: 'CATEGORY_NOT_FOUND' });
    const missingTarget = await call('POST', '/drawguess/categories/move-words', {
      wordIds: ['route-w0'],
      to: 'missingCategory',
    });
    expect(missingTarget.status).toBe(404);

    const badOrder = await call('PUT', '/drawguess/categories/order', { ids: ['missingCategory'] });
    expect(badOrder.status).toBe(400);
    expect(await badOrder.json()).toEqual({ success: false, reason: 'CATEGORY_ORDER_INVALID' });

    const badShape = await call('PATCH', '/drawguess/categories/Bad-Id', { name: '无' });
    expect(badShape.status).toBe(400);
    expect(await badShape.json()).toEqual({ success: false, reason: 'VALIDATION_ERROR' });

    expect((await call('GET', '/mahjong/categories')).status).toBe(400);
    // Body ids and names are parsed at the boundary too.
    expect((await call('POST', '/drawguess/categories', { name: '' })).status).toBe(400);
    expect((await call('POST', '/drawguess/categories', { name: 'a\u0000b' })).status).toBe(400);
    expect(
      (await call('POST', '/drawguess/categories/move-words', { wordIds: ['x'], to: 'Bad-Id' }))
        .status,
    ).toBe(400);
    // A malformed order id is the request's shape, not a wrong permutation.
    const badOrderId = await call('PUT', '/drawguess/categories/order', { ids: ['Bad-Id'] });
    expect(await badOrderId.json()).toMatchObject({ success: false, reason: 'VALIDATION_ERROR' });
    const fib = await seedWordCategory('fibking', '路由空搜索');
    const blankQuery = await call('POST', `/fibking/categories/${fib.id}/searches`, {
      query: '   ',
    });
    expect(blankQuery.status).toBe(400);
    expect(await blankQuery.json()).toMatchObject({ success: false, reason: 'VALIDATION_ERROR' });
    // Refused by the body schema before any lookup: the ids do not exist, so a looser cap would
    // surface as CATEGORY_WORDS_NOT_FOUND instead.
    const target = await seedWordCategory('drawguess', '路由太多');
    const tooMany = await call('POST', '/drawguess/categories/move-words', {
      wordIds: Array.from({ length: WORD_CATEGORY_MOVE_LIMIT + 1 }, (_, index) => `w${index}`),
      to: target.id,
    });
    expect(tooMany.status).toBe(400);
    const refusal = await tooMany.json<{ reason: string; detail: string }>();
    expect(refusal.reason).toBe('VALIDATION_ERROR');
    expect(refusal.detail).toMatch(/^wordIds: /);
  });

  it('answers corrupt stored data with a 500, not a client error', async () => {
    const from = await seedWordCategory('drawguess', '路由坏数据');
    const to = await seedWordCategory('drawguess', '路由坏数据目标');
    // Valid JSON but not an object: the merge's material parse fails inside the Worker.
    await env.DB.batch(routeSubmission('route-item', 'i1', from.id, 'pending', '[]'));
    try {
      const merged = await call('POST', `/drawguess/categories/${from.id}/merge`, { to: to.id });
      expect(merged.status).toBe(500);
      expect(await merged.json()).toEqual({ success: false, reason: 'INTERNAL_ERROR' });
    } finally {
      await dropRouteSubmissions();
    }
  });

  it('answers a delete that fails for any other reason than a reference with a 500', async () => {
    const category = await seedWordCategory('drawguess', '路由删坏');
    await env.DB.prepare(
      `CREATE TRIGGER test_route_delete_boom BEFORE DELETE ON word_categories
       WHEN OLD.id = '${category.id}' BEGIN SELECT RAISE(ABORT, 'boom'); END`,
    ).run();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const failed = await call('DELETE', `/drawguess/categories/${category.id}`);
      expect(failed.status).toBe(500);
      expect(await failed.json()).toEqual({ success: false, reason: 'INTERNAL_ERROR' });
      // Logged once as a failure with the request context, never as a refusal.
      const logged = error.mock.calls.map(([line]): unknown => JSON.parse(String(line)));
      expect(logged).toContainEqual(
        expect.objectContaining({
          module: 'admin-word-category',
          msg: 'category request failed',
          method: 'DELETE',
          path: `/admin/words/drawguess/categories/${category.id}`,
        }),
      );
      expect(error.mock.calls.map(([line]) => String(line)).join('\n')).toContain('boom');
      expect(warn.mock.calls.map(([line]) => String(line)).join('\n')).not.toContain(
        'category request refused',
      );
    } finally {
      await env.DB.prepare('DROP TRIGGER test_route_delete_boom').run();
    }
  });

  it('answers a word move that fails for any other reason than a review with a 500', async () => {
    const from = await seedWordCategory('drawguess', '路由搬坏');
    const to = await seedWordCategory('drawguess', '路由搬坏目标');
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO drawguess_words (id, word, pinyin_initials, category, difficulty, status, created_at)
         VALUES ('route-w4', '路由搬坏词', 'lybhc', ?, 'easy', 'active', datetime('now'))`,
      ).bind(from.id),
      ...routeSubmission(
        'route-boom',
        'route-w4',
        from.id,
        'pending',
        JSON.stringify({ word: '路由搬坏词', category: from.id }),
      ),
    ]);
    await env.DB.prepare(
      `CREATE TRIGGER test_route_move_boom BEFORE UPDATE OF category ON word_submission_items
       WHEN OLD.id = 'route-boom' BEGIN SELECT RAISE(ABORT, 'boom'); END`,
    ).run();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const failed = await call('POST', '/drawguess/categories/move-words', {
        wordIds: ['route-w4'],
        to: to.id,
      });
      expect(failed.status).toBe(500);
      expect(await failed.json()).toEqual({ success: false, reason: 'INTERNAL_ERROR' });
      const logged = error.mock.calls.map(([line]): unknown => JSON.parse(String(line)));
      expect(logged).toContainEqual(
        expect.objectContaining({
          module: 'admin-word-category',
          msg: 'category request failed',
          method: 'POST',
          path: '/admin/words/drawguess/categories/move-words',
        }),
      );
      expect(error.mock.calls.map(([line]) => String(line)).join('\n')).toContain('boom');
      expect(warn.mock.calls.map(([line]) => String(line)).join('\n')).not.toContain(
        'category request refused',
      );
    } finally {
      await env.DB.prepare('DROP TRIGGER test_route_move_boom').run();
      await dropRouteSubmissions();
    }
    const word = await env.DB.prepare(
      "SELECT category FROM drawguess_words WHERE id = 'route-w4'",
    ).first<{ category: string }>();
    expect(word?.category).toBe(from.id);
  });

  it('refuses a move whose submissions are under review with 409 and a self-merge with 400', async () => {
    const from = await seedWordCategory('drawguess', '路由审核中');
    const to = await seedWordCategory('drawguess', '路由审核目标');
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO drawguess_words (id, word, pinyin_initials, category, difficulty, status, created_at)
         VALUES ('route-w3', '路由审核词', 'lyshc', ?, 'easy', 'active', datetime('now'))`,
      ).bind(from.id),
      ...routeSubmission(
        'route-review',
        'route-w3',
        from.id,
        'reviewing',
        JSON.stringify({ word: '路由审核词', category: from.id }),
      ),
    ]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const reviewing = await call('POST', '/drawguess/categories/move-words', {
        wordIds: ['route-w3'],
        to: to.id,
      });
      expect(reviewing.status).toBe(409);
      expect(await reviewing.json()).toEqual({
        success: false,
        reason: 'CATEGORY_SUBMISSIONS_REVIEWING',
      });
      // The refusal log names the submission and keeps the D1 trigger's message as the cause.
      const refusals = warn.mock.calls
        .map(([line]) => String(line))
        .filter((line) => line.includes('category request refused'));
      expect(refusals).toHaveLength(1);
      const logged = z
        .object({ reason: z.string(), error: z.string(), cause: z.string() })
        .parse(JSON.parse(refusals[0] ?? ''));
      expect(logged.reason).toBe('CATEGORY_SUBMISSIONS_REVIEWING');
      expect(logged.error).toMatch(/keep their category: route-review\b/);
      expect(logged.cause).toMatch(/keep their category: route-review\b/);
    } finally {
      warn.mockRestore();
      await dropRouteSubmissions();
    }
    const self = await call('POST', `/drawguess/categories/${to.id}/merge`, { to: to.id });
    expect(self.status).toBe(400);
    expect(await self.json()).toEqual({ success: false, reason: 'CATEGORY_MERGE_INTO_SELF' });
    const unknownWords = await call('POST', '/drawguess/categories/move-words', {
      wordIds: ['route-no-such-word'],
      to: to.id,
    });
    expect(unknownWords.status).toBe(400);
    expect(await unknownWords.json()).toEqual({
      success: false,
      reason: 'CATEGORY_WORDS_NOT_FOUND',
    });
  });

  it('refuses to delete a category in use; merging empties it', async () => {
    const used = await seedWordCategory('drawguess', '路由有词');
    await env.DB.prepare(
      `INSERT INTO drawguess_words (id, word, pinyin_initials, category, difficulty, status, created_at)
       VALUES ('route-w1', '路由词', 'lyc', ?, 'easy', 'active', datetime('now'))`,
    )
      .bind(used.id)
      .run();
    const refused = await call('DELETE', `/drawguess/categories/${used.id}`);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ success: false, reason: 'CATEGORY_IN_USE' });

    const target = await seedWordCategory('drawguess', '路由目标');
    const merged = await call('POST', `/drawguess/categories/${used.id}/merge`, { to: target.id });
    expect(merged.status).toBe(200);
    expect(await merged.json()).toMatchObject({ changes: { words: 1 } });
    expect((await call('DELETE', `/drawguess/categories/${target.id}`)).status).toBe(409);
  });

  it('moves words and adds fibking searches', async () => {
    const from = await seedWordCategory('drawguess', '路由搬出');
    const to = await seedWordCategory('drawguess', '路由搬入');
    await env.DB.prepare(
      `INSERT INTO drawguess_words (id, word, pinyin_initials, category, difficulty, status, created_at)
       VALUES ('route-w2', '路由搬词', 'lybc', ?, 'easy', 'active', datetime('now'))`,
    )
      .bind(from.id)
      .run();
    const moved = await call('POST', '/drawguess/categories/move-words', {
      wordIds: ['route-w2'],
      to: to.id,
    });
    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({ changes: { words: 1 } });

    const fib = await seedWordCategory('fibking', '路由搜索');
    const added = await call('POST', `/fibking/categories/${fib.id}/searches`, {
      query: '路由 搜索',
    });
    expect(added.status).toBe(201);
    expect(await added.json()).toMatchObject({ search: { query: '路由 搜索' } });
  });

  it("moves fibking generation packs by id, refusing packs that are not the category's", async () => {
    const from = await seedWordCategory('fibking', '路由包搬出');
    const to = await seedWordCategory('fibking', '路由包搬入');
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO fib_word_supply_months (id) VALUES ('2026-12') ON CONFLICT (id) DO NOTHING",
      ),
      ...['route-p1', 'route-p2'].map((id) =>
        env.DB.prepare(
          `INSERT INTO fib_word_packs (id, month_id, request_token, category, status, created_at)
           VALUES (?, '2026-12', ?, ?, 'failed', datetime('now'))`,
        ).bind(id, `token-${id}`, from.id),
      ),
    ]);
    const moved = await call('POST', `/fibking/categories/${from.id}/move-packs`, {
      packIds: ['route-p1'],
      to: to.id,
    });
    expect(moved.status).toBe(200);
    expect(await moved.json()).toEqual({
      changes: { words: 0, packs: 1, submissions: 0, searches: 0 },
    });
    const { results } = await env.DB.prepare(
      "SELECT id, category FROM fib_word_packs WHERE id LIKE 'route-p%' ORDER BY id",
    ).all();
    expect(results).toEqual([
      { id: 'route-p1', category: to.id },
      { id: 'route-p2', category: from.id },
    ]);

    const third = await seedWordCategory('fibking', '路由包别处');
    const notMine = await call('POST', `/fibking/categories/${to.id}/move-packs`, {
      packIds: ['route-p2'],
      to: third.id,
    });
    expect(notMine.status).toBe(400);
    expect(await notMine.json()).toEqual({ success: false, reason: 'CATEGORY_PACKS_NOT_FOUND' });
    const missingTarget = await call('POST', `/fibking/categories/${from.id}/move-packs`, {
      packIds: ['route-p2'],
      to: 'missingCategory',
    });
    expect(missingTarget.status).toBe(404);
    expect(await missingTarget.json()).toEqual({ success: false, reason: 'CATEGORY_NOT_FOUND' });
    // Refused by the body schema before any lookup: the ids do not exist, so a looser cap would
    // surface as CATEGORY_PACKS_NOT_FOUND instead.
    const tooMany = await call('POST', `/fibking/categories/${from.id}/move-packs`, {
      packIds: Array.from({ length: WORD_CATEGORY_MOVE_LIMIT + 1 }, (_, index) => `p${index}`),
      to: to.id,
    });
    expect(tooMany.status).toBe(400);
    const refusal = await tooMany.json<{ success: boolean; reason: string; detail: string }>();
    expect(refusal).toMatchObject({ success: false, reason: 'VALIDATION_ERROR' });
    expect(refusal.detail).toMatch(/^packIds: /);
  });
});
