/**
 * HTTP surface of admin word-category management: status codes and bodies the admin UI decodes.
 * Operation semantics are covered against D1 in platform/wordSupply/__tests__/categories.test.ts.
 */
import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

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

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM word_category_changes'),
    env.DB.prepare('DELETE FROM drawguess_words'),
  ]);
});

describe('admin word category routes', () => {
  it('requires the admin token', async () => {
    expect((await call('GET', '/drawguess/categories', undefined, null)).status).toBe(401);
  });

  it('lists, creates and renames, with conflicts as 409', async () => {
    const created = await call('POST', '/drawguess/categories', { name: '路由新建' });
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

  it('maps domain failures to 400 with a machine-readable reason', async () => {
    const missing = await call('PATCH', '/drawguess/categories/missingCategory', { name: '无' });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ success: false, reason: 'CATEGORY_NOT_FOUND' });

    const badOrder = await call('PUT', '/drawguess/categories/order', { ids: ['missingCategory'] });
    expect(badOrder.status).toBe(400);
    expect(await badOrder.json()).toEqual({ success: false, reason: 'CATEGORY_ORDER_INVALID' });

    const badShape = await call('PATCH', '/drawguess/categories/Bad-Id', { name: '无' });
    expect(badShape.status).toBe(400);
    expect(await badShape.json()).toEqual({ success: false, reason: 'VALIDATION_ERROR' });

    expect((await call('GET', '/mahjong/categories')).status).toBe(400);
    expect((await call('POST', '/drawguess/categories', { name: '' })).status).toBe(400);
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
});
