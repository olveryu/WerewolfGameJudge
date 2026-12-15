/**
 * Admin game word-supply endpoints — integration tests.
 *
 * Verifies GET /admin/games/words/stats returns the per-game dashboard shape,
 * rejects unknown games, requires the admin token, and POST
 * /admin/games/words/trigger-supply enqueues a workflow run.
 * Runs in the Workers runtime via @cloudflare/vitest-plugin with D1.
 */

import {
  GAME_WORD_GAMES,
  type GameWordGame,
  type GameWordsStats,
  type TriggerSupplyResult,
  WORD_SUBMISSION_ITEM_LIMIT,
  type WordCategoryId,
  wordCategoryIdSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { readWordCategoryIds, seedWordCategory } from '../../../../test/wordCategories';
import {
  listWordCategories,
  listWordCategorySummaries,
} from '../../../platform/wordSupply/categories';
import {
  getGameWordsStats,
  listLibraryItems,
  triggerGameWordSupply,
  type TriggerSupplyInput,
} from '../gameWords';

const ADMIN_TOKEN = 'test-admin-token-do-not-use-in-production';

afterEach(() => vi.restoreAllMocks());

const fetchWordsStats = (path: string, token: string | null): Promise<Response> =>
  SELF.fetch(`https://test.local${path}`, {
    headers: token === null ? {} : { 'X-Admin-Token': token },
  });

const postTriggerSupply = (path: string, token: string, body: unknown): Promise<Response> =>
  SELF.fetch(`https://test.local${path}`, {
    method: 'POST',
    headers: { 'X-Admin-Token': token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM word_submission_events'),
    env.DB.prepare('DELETE FROM word_submission_actions'),
    env.DB.prepare('DELETE FROM word_submission_control_events'),
    env.DB.prepare('DELETE FROM word_submission_credentials'),
    env.DB.prepare('DELETE FROM word_submission_items'),
    env.DB.prepare('DELETE FROM word_submission_batches'),
    env.DB.prepare('DELETE FROM word_submission_agents'),
    env.DB.prepare('DELETE FROM editorial_model_requests'),
    env.DB.prepare('DELETE FROM fib_word_provider_requests'),
    env.DB.prepare('DELETE FROM word_submission_evidence_requests'),
    env.DB.prepare('DELETE FROM fib_word_sequence'),
    env.DB.prepare('DELETE FROM fib_words'),
    env.DB.prepare('DELETE FROM fib_word_generation_cycles'),
    env.DB.prepare('DELETE FROM fib_word_packs'),
    env.DB.prepare('DELETE FROM fib_word_supply_months'),
    env.DB.prepare('DELETE FROM drawguess_word_packs'),
    env.DB.prepare('DELETE FROM decrypto_word_packs'),
    env.DB.prepare('DELETE FROM decrypto_words'),
    env.DB.prepare('DELETE FROM undercover_word_pairs'),
    env.DB.prepare('DELETE FROM undercover_word_packs'),
    env.DB.prepare("UPDATE database_capacity SET state = 'normal' WHERE id = 1"),
  ]);
  await env.DB.prepare(
    `INSERT INTO fib_words (id, word, core_meaning, usage_note, category, source, status, selection_key, created_at, activated_at)
     VALUES ('w1', '测试词', '含义', '用法', 'testCategory', 'local', 'active', 1, datetime('now'), datetime('now'))`,
  ).run();
  await env.DB.prepare(
    `INSERT INTO fib_word_supply_months (id, requests_reserved, published_count)
     VALUES ('2026-09', 3, 2)`,
  ).run();
});

describe('GET /admin/games/words/stats', () => {
  async function seedAgent(game: GameWordGame) {
    await env.DB.prepare(
      `INSERT INTO word_submission_agents (id, name, description, games_json, status, daily_quota, pending_quota, created_at)
       VALUES ('budget-agent', 'Muse', '', ?, 'active', 1000, 1000, '2026-01-01T00:00:00.000Z')`,
    )
      .bind(JSON.stringify([game]))
      .run();
  }

  /** Items arrive in agent batches of at most WORD_SUBMISSION_ITEM_LIMIT, one batch per chunk. */
  async function addSubmissions(game: GameWordGame, start: number, end: number) {
    for (let first = start; first <= end; first += WORD_SUBMISSION_ITEM_LIMIT) {
      const last = Math.min(end, first + WORD_SUBMISSION_ITEM_LIMIT - 1);
      const batchId = `budget-batch-${first}`;
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO word_submission_batches (id, agent_id, game, idempotency_key, request_hash, created_at)
           VALUES (?, 'budget-agent', ?, ?, 'budget-hash', ?)`,
        ).bind(batchId, game, batchId, new Date(Date.UTC(2026, 0, 1) + first * 1000).toISOString()),
        env.DB.prepare(
          `WITH RECURSIVE n(i) AS (SELECT CAST(? AS INTEGER) UNION ALL SELECT i + 1 FROM n WHERE i < ?)
           INSERT INTO word_submission_items (id, batch_id, game, client_item_id, identity, content_hash,
             title, category, material_json, status, duplicate_of, revision)
           SELECT 'budget-item-' || i, ?, ?, 'budget-item-' || i, 'identity-' || i,
             'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd', '词' || i, 'otherTestCategory',
             '{}', CASE WHEN i % 2 = 0 THEN 'pending' ELSE 'published' END, NULL, 0 FROM n`,
        ).bind(first, last, batchId, game),
      ]);
    }
  }

  async function addFibWords(start: number, end: number) {
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT CAST(? AS INTEGER) UNION ALL SELECT i + 1 FROM n WHERE i < ?)
       INSERT INTO fib_words (id, word, core_meaning, usage_note, category, source, status, selection_key, created_at, activated_at)
       SELECT 'budget-word-' || i, '预算词' || i, '含义', '用法', 'testCategory', 'local', 'active', 100 + i,
         datetime('now'), datetime('now') FROM n`,
    )
      .bind(start, end)
      .run();
  }

  it('reads the same rows on page open after the library grows tenfold', async () => {
    await seedAgent('fibking');
    await addFibWords(1, 90);
    await addSubmissions('fibking', 1, 90);
    const measured = createRowCountingDb(env.DB);
    async function openPage() {
      measured.reset();
      const stats = await getGameWordsStats({ ...env, DB: measured.db }, 'fibking');
      const library = await listLibraryItems(measured.db, { game: 'fibking' });
      const categories = await listWordCategorySummaries(measured.db, 'fibking');
      return { stats, library, categories, rowsRead: measured.counts.rowsRead };
    }
    const small = await openPage();
    await addFibWords(91, 900);
    await addSubmissions('fibking', 91, 900);
    const large = await openPage();
    expect(large.stats.categories.find(({ id }) => id === 'testCategory')?.active).toBe(901);
    expect(large.library.totals.submissions).toMatchObject({ pending: 450, published: 450 });
    expect(large.categories.find(({ id }) => id === 'otherTestCategory')?.submissions).toBe(900);
    // Counters and the first page's batches only (the page reads into the third batch, so both
    // sizes have one): nothing scales with words or submissions.
    expect(large.rowsRead).toBe(small.rowsRead);
  });

  it('fails loudly with the game when a category has no counter row', async () => {
    // A throwaway category: the D1 state is shared across this file's tests.
    const broken = await seedWordCategory('fibking');
    await env.DB.prepare("DELETE FROM word_category_counts WHERE game = 'fibking' AND category = ?")
      .bind(broken.id)
      .run();
    try {
      await expect(getGameWordsStats(env, 'fibking')).rejects.toThrow(
        'WORD_CATEGORY_COUNTS_INVALID: fibking stats',
      );
      await expect(listWordCategorySummaries(env.DB, 'fibking')).rejects.toThrow(
        'WORD_CATEGORY_COUNTS_INVALID: fibking category summaries',
      );
      await expect(listLibraryItems(env.DB, { game: 'fibking' })).rejects.toThrow(
        'WORD_CATEGORY_COUNTS_INVALID: fibking library totals',
      );
    } finally {
      await env.DB.prepare("DELETE FROM word_categories WHERE game = 'fibking' AND id = ?")
        .bind(broken.id)
        .run();
    }
  });

  it.each(GAME_WORD_GAMES)(
    'lists every %s D1 category in admin order, including a new one before it has words',
    async (game) => {
      const created = await seedWordCategory(game);
      const response = await fetchWordsStats(`/admin/games/words/stats?game=${game}`, ADMIN_TOKEN);
      expect(response.status).toBe(200);
      const body = await response.json<GameWordsStats>();
      expect(body.categories.map(({ id }) => id)).toEqual(
        (await listWordCategories(env.DB, game)).map(({ id }) => id),
      );
      expect(body.categories.at(-1)).toEqual({ id: created.id, name: created.name, active: 0 });
    },
  );

  it('returns the fibking dashboard shape', async () => {
    const resp = await fetchWordsStats('/admin/games/words/stats?game=fibking', ADMIN_TOKEN);
    expect(resp.status).toBe(200);
    const body = await resp.json<GameWordsStats>();
    expect(Object.keys(body).sort()).toEqual(
      ['categories', 'game', 'reviewDecisions', 'supplyEnabled'].sort(),
    );
    expect(body.game).toBe('fibking');
    expect(body.categories.find((category) => category.id === 'testCategory')).toEqual({
      id: 'testCategory',
      name: '测试分类',
      active: 1,
    });
    expect(body.categories.find((category) => category.id === 'testCategoryC')).toEqual({
      id: 'testCategoryC',
      name: '测试分类C',
      active: 0,
    });
    expect(typeof body.supplyEnabled).toBe('boolean');
  });

  it('keeps active counts exact through disabling and moving words', async () => {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO fib_words (id, word, core_meaning, usage_note, category, source, status, selection_key, created_at, activated_at)
         VALUES ('w2', '词二', '含义', '用法', 'testCategory', 'local', 'active', 2, datetime('now'), datetime('now'))`,
      ),
      env.DB.prepare("UPDATE fib_words SET category = 'testCategoryD' WHERE id = 'w1'"),
      env.DB.prepare(
        `UPDATE fib_words SET status = 'disabled', disabled_at = datetime('now'), status_reason = 'manual'
         WHERE id = 'w2'`,
      ),
    ]);
    const stats = await getGameWordsStats(env, 'fibking');
    const active = (id: string) => stats.categories.find((category) => category.id === id)?.active;
    expect(active('testCategory')).toBe(0);
    expect(active('testCategoryD')).toBe(1);
    const summaries = await listWordCategorySummaries(env.DB, 'fibking');
    expect(summaries.find(({ id }) => id === 'testCategory')).toMatchObject({
      activeWords: 0,
      totalWords: 1,
    });
  });

  it('reports the submission review pass rate from model verdicts and follows re-reviews', async () => {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO word_submission_agents (id, name, description, games_json, status, daily_quota, pending_quota, created_at)
         VALUES ('agent-1', 'Muse', '', '["fibking"]', 'active', 100, 100, datetime('now'))`,
      ),
      env.DB.prepare(
        `INSERT INTO word_submission_batches (id, agent_id, game, idempotency_key, request_hash, created_at)
         VALUES ('batch-1', 'agent-1', 'fibking', 'key-1', 'hash-1', datetime('now'))`,
      ),
      env.DB.prepare(
        `INSERT INTO word_submission_items
         (id, batch_id, game, client_item_id, identity, content_hash, title, category, material_json, status, review_json)
         VALUES
         ('00000000-0000-4000-8000-000000000001', 'batch-1', 'fibking', 'passed-1', 'identity-1', '${'a'.repeat(64)}', '通过词', 'testCategory', '{}', 'passed', '{"passed":true,"canOverride":true,"reason":"ok","checks":{},"details":{}}'),
         ('00000000-0000-4000-8000-000000000002', 'batch-1', 'fibking', 'passed-2', 'identity-2', '${'b'.repeat(64)}', '通过词二', 'testCategory', '{}', 'passed', '{"passed":true,"canOverride":true,"reason":"ok","checks":{},"details":{}}'),
         ('00000000-0000-4000-8000-000000000003', 'batch-1', 'fibking', 'rejected-1', 'identity-3', '${'c'.repeat(64)}', '拒绝词', 'testCategoryC', '{}', 'rejected', '{"passed":false,"canOverride":true,"reason":"no","checks":{},"details":{}}'),
         ('00000000-0000-4000-8000-000000000004', 'batch-1', 'fibking', 'approved-1', 'identity-4', '${'d'.repeat(64)}', '人工通过词', 'testCategory', '{}', 'passed', NULL)`,
      ),
    ]);
    const resp = await fetchWordsStats('/admin/games/words/stats?game=fibking', ADMIN_TOKEN);
    expect(resp.status).toBe(200);
    const body = await resp.json<GameWordsStats>();
    // Two model passes and one model rejection; the human-approved item
    // carries no review_json and is not a model verdict, so it is not counted.
    expect(body.reviewDecisions).toEqual([
      { decision: 'accepted', count: 2 },
      { decision: 'rejected', count: 1 },
    ]);
    await env.DB.prepare(
      `UPDATE word_submission_items SET status = 'rejected',
         review_json = '{"passed":false,"canOverride":true,"reason":"no","checks":{},"details":{}}'
       WHERE id = '00000000-0000-4000-8000-000000000001'`,
    ).run();
    expect((await getGameWordsStats(env, 'fibking')).reviewDecisions).toEqual([
      { decision: 'accepted', count: 1 },
      { decision: 'rejected', count: 2 },
    ]);
  });

  it.each(['undercover', 'drawguess', 'decrypto', 'drawbluff'] as const)(
    'returns the %s dashboard shape',
    async (game) => {
      const resp = await fetchWordsStats(`/admin/games/words/stats?game=${game}`, ADMIN_TOKEN);
      expect(resp.status).toBe(200);
      const body = await resp.json<GameWordsStats>();
      expect(body.game).toBe(game);
      expect(body.reviewDecisions.map(({ decision }) => decision)).toEqual([
        'accepted',
        'rejected',
      ]);
    },
  );

  it('rejects unknown games and missing tokens', async () => {
    const badGame = await fetchWordsStats('/admin/games/words/stats?game=mahjong', ADMIN_TOKEN);
    expect(badGame.status).toBe(400);
    const noToken = await fetchWordsStats('/admin/games/words/stats?game=fibking', null);
    expect(noToken.status).toBe(401);
  });
});

describe('POST /admin/games/words/trigger-supply', () => {
  /** A suppliable category per game: fibking needs one that has search queries. */
  async function suppliableCategory(game: GameWordGame): Promise<WordCategoryId> {
    if (game !== 'fibking') return (await readWordCategoryIds(game))[0];
    return wordCategoryIdSchema.parse(
      (
        await env.DB.prepare('SELECT category FROM fib_word_searches ORDER BY id LIMIT 1').first<{
          category: string;
        }>()
      )?.category,
    );
  }

  it('enqueues even when the editorial log already holds requests: no budget gate', async () => {
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 8)
       INSERT INTO editorial_model_requests (id, owner, model, claimed_at)
       SELECT 'budget-' || i, 'test', 'model', ? FROM n`,
    )
      .bind(new Date().toISOString())
      .run();
    const workflow = vi.spyOn(env.DRAWGUESS_WORD_SUPPLY, 'createBatch').mockResolvedValue([]);
    const resp = await postTriggerSupply('/admin/games/words/trigger-supply', ADMIN_TOKEN, {
      game: 'drawguess',
      category: await suppliableCategory('drawguess'),
    });
    expect(resp.status).toBe(202);
    expect(workflow).toHaveBeenCalledOnce();
  });

  it.each(GAME_WORD_GAMES)('enqueues a %s workflow run and echoes the request', async (game) => {
    const category = await suppliableCategory(game);
    const resp = await postTriggerSupply('/admin/games/words/trigger-supply', ADMIN_TOKEN, {
      game,
      category,
    });
    expect(resp.status).toBe(202);
    const body = await resp.json<TriggerSupplyResult>();
    expect(body).toMatchObject({ game });
    expect(body.workflowId).toMatch(new RegExp(`^${game}-manual-[0-9a-f-]+$`));
  });

  it.each(GAME_WORD_GAMES)('selects only the %s workflow binding', async (game) => {
    const workflows = {
      fibking: vi.spyOn(env.FIB_WORD_SUPPLY, 'createBatch').mockResolvedValue([]),
      undercover: vi.spyOn(env.UNDERCOVER_WORD_SUPPLY, 'createBatch').mockResolvedValue([]),
      drawguess: vi.spyOn(env.DRAWGUESS_WORD_SUPPLY, 'createBatch').mockResolvedValue([]),
      decrypto: vi.spyOn(env.DECRYPTO_WORD_SUPPLY, 'createBatch').mockResolvedValue([]),
      drawbluff: vi.spyOn(env.DRAWBLUFF_WORD_SUPPLY, 'createBatch').mockResolvedValue([]),
    };
    const input: TriggerSupplyInput = { game, category: await suppliableCategory(game) };
    const result = await triggerGameWordSupply(env, input);
    for (const candidateGame of GAME_WORD_GAMES) {
      expect(workflows[candidateGame]).toHaveBeenCalledTimes(candidateGame === game ? 1 : 0);
    }
    const request = workflows[game].mock.calls[0][0][0];
    expect(request.id).toBe(result.workflowId);
    expect(request.params?.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(request.params?.runId).toEqual(expect.any(String));
    expect(request.params?.category).toBe(input.category);
  });

  it.each(GAME_WORD_GAMES)('rejects a %s category that is not in D1', async (game) => {
    const workflow = vi.spyOn(env.FIB_WORD_SUPPLY, 'createBatch').mockResolvedValue([]);
    const resp = await postTriggerSupply('/admin/games/words/trigger-supply', ADMIN_TOKEN, {
      game,
      category: 'missingCategory',
    });
    expect(resp.status).toBe(404);
    expect(await resp.json()).toMatchObject({ success: false, reason: 'CATEGORY_NOT_FOUND' });
    expect(workflow).not.toHaveBeenCalled();
  });

  it('rejects a fibking category without search queries', async () => {
    const workflow = vi.spyOn(env.FIB_WORD_SUPPLY, 'createBatch').mockResolvedValue([]);
    const category = await seedWordCategory('fibking');
    const resp = await postTriggerSupply('/admin/games/words/trigger-supply', ADMIN_TOKEN, {
      game: 'fibking',
      category: category.id,
    });
    expect(resp.status).toBe(400);
    expect(await resp.json()).toMatchObject({
      success: false,
      reason: 'CATEGORY_HAS_NO_SEARCHES',
    });
    expect(workflow).not.toHaveBeenCalled();
  });

  it('answers a dispatch failure that is not a category refusal with a 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(env.DRAWGUESS_WORD_SUPPLY, 'createBatch').mockRejectedValue(new Error('boom'));
    const resp = await postTriggerSupply('/admin/games/words/trigger-supply', ADMIN_TOKEN, {
      game: 'drawguess',
      category: await suppliableCategory('drawguess'),
    });
    expect(resp.status).toBe(500);
    expect(await resp.json()).toEqual({ success: false, reason: 'INTERNAL_ERROR' });
  });

  it('rejects invalid bodies and missing tokens', async () => {
    const badBody = await postTriggerSupply('/admin/games/words/trigger-supply', ADMIN_TOKEN, {
      game: 'mahjong',
    });
    expect(badBody.status).toBe(400);
    const wrongToken = await postTriggerSupply('/admin/games/words/trigger-supply', 'wrong', {
      game: 'fibking',
    });
    expect(wrongToken.status).toBe(403);
  });
});

describe('GET /admin/words/:game/library-items', () => {
  async function seedLibrary() {
    await env.DB.batch([
      // Delete dependents first: events reference items/actions, control
      // events and credentials reference agents (the agent insert trigger
      // writes a control event, so agents cannot be deleted bare).
      env.DB.prepare('DELETE FROM word_submission_events'),
      env.DB.prepare('DELETE FROM word_submission_actions'),
      env.DB.prepare('DELETE FROM word_submission_control_events'),
      env.DB.prepare('DELETE FROM word_submission_credentials'),
      env.DB.prepare('DELETE FROM word_submission_items'),
      env.DB.prepare('DELETE FROM word_submission_batches'),
      env.DB.prepare('DELETE FROM word_submission_agents'),
      env.DB.prepare(
        `INSERT INTO word_submission_agents (id, name, description, games_json, status, daily_quota, pending_quota, created_at)
         VALUES ('agent-1', 'Muse', '', '["fibking"]', 'active', 1000, 1000, '2026-01-01T00:00:00.000Z')`,
      ),
      env.DB.prepare(
        `INSERT INTO word_submission_batches (id, agent_id, game, idempotency_key, request_hash, created_at)
         VALUES ('batch-1', 'agent-1', 'fibking', 'key-1', 'hash-1', '2026-01-02T00:00:00.000Z')`,
      ),
    ]);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO word_submission_items (id, batch_id, game, client_item_id, identity, content_hash,
           title, category, material_json, verified_material_json, status, duplicate_of, revision)
         VALUES ('10000000-0000-4000-8000-000000000001', 'batch-1', 'fibking', 'item-1', '秋审',
           'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '秋审', 'testCategory',
           '{"word":"秋审","definition":{"coreMeaning":"提交的释义。","usageNote":"用法。"},"category":"plants","references":[]}',
           '{"word":"秋审","definition":{"coreMeaning":"已核实的释义。","usageNote":"用法。"},"category":"plants","source":"local","evidence":[]}',
           'pending', NULL, 0)`,
      ),
      env.DB.prepare(
        `INSERT INTO word_submission_items (id, batch_id, game, client_item_id, identity, content_hash,
           title, category, material_json, status, duplicate_of, revision)
         VALUES ('10000000-0000-4000-8000-000000000002', 'batch-1', 'fibking', 'item-2', '已发布词',
           'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '已发布词', 'testCategory',
           '{"word":"已发布词","definition":{"coreMeaning":"已发布释义。","usageNote":"用法。"},"category":"plants","references":[]}',
           'published', 'inventory:已发布词', 0)`,
      ),
    ]);
  }

  it('lists submissions oldest first with definitions and totals', async () => {
    await seedLibrary();
    const result = await listLibraryItems(env.DB, { game: 'fibking' });
    expect(result.items.map((item) => item.id)).toEqual([
      '10000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000002',
    ]);
    expect(result.items[0]).toMatchObject({
      title: '秋审',
      // Verified material wins over the submitted material.
      definition: '已核实的释义。',
      batchId: 'batch-1',
      agentName: 'Muse',
      status: 'pending',
      duplicateOf: null,
      contentHash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      revision: 0,
    });
    expect(result.items[1]).toMatchObject({
      title: '已发布词',
      definition: '已发布释义。',
      status: 'published',
      duplicateOf: 'inventory:已发布词',
    });
    expect(result.totals).toEqual({ submissions: { pending: 1, published: 1 } });
    expect(result.nextCursor).toBeNull();
  });

  it('filters by status and keeps totals unfiltered', async () => {
    await seedLibrary();
    const pending = await listLibraryItems(env.DB, { game: 'fibking', status: 'pending' });
    expect(pending.items.map((item) => item.id)).toEqual(['10000000-0000-4000-8000-000000000001']);
    // Totals ignore the filter, so the bars stay stable while filtering.
    expect(pending.totals).toEqual({ submissions: { pending: 1, published: 1 } });
    const published = await listLibraryItems(env.DB, {
      game: 'fibking',
      status: 'published',
    });
    expect(published.items.map((item) => item.id)).toEqual([
      '10000000-0000-4000-8000-000000000002',
    ]);
  });

  it('filters by exact category while keeping totals unfiltered', async () => {
    await seedLibrary();
    await env.DB.prepare(
      `UPDATE word_submission_items SET category = 'testCategoryE'
       WHERE id = '10000000-0000-4000-8000-000000000002'`,
    ).run();

    const plants = await listLibraryItems(env.DB, { game: 'fibking', category: 'testCategory' });
    expect(plants.items.map((item) => item.title)).toEqual(['秋审']);
    expect(plants).not.toHaveProperty('categories');
    expect(plants.totals).toEqual({ submissions: { pending: 1, published: 1 } });

    const internet = await listLibraryItems(env.DB, { game: 'fibking', category: 'testCategoryE' });
    expect(internet.items.map((item) => item.title)).toEqual(['已发布词']);
  });

  it('searches titles as literal substrings', async () => {
    await seedLibrary();
    const found = await listLibraryItems(env.DB, { game: 'fibking', search: '秋审' });
    expect(found.items.map((item) => item.title)).toEqual(['秋审']);
    const categoryIsNotSearch = await listLibraryItems(env.DB, {
      game: 'fibking',
      search: 'testCategory',
    });
    expect(categoryIsNotSearch.items).toEqual([]);
    const wildcard = await listLibraryItems(env.DB, { game: 'fibking', search: '%' });
    expect(wildcard.items).toEqual([]);
  });

  it('searches titles past the D1 LIKE pattern limit, literally and ASCII case-insensitively', async () => {
    await seedLibrary();
    const longTitle = '秋'.repeat(30);
    const titles = [longTitle, 'a%b', 'a_b', 'axb', 'a\\b', 'Mixed Case', 'Élan'];
    await env.DB.batch(
      titles.map((title, index) =>
        env.DB.prepare(
          `INSERT INTO word_submission_items (id, batch_id, game, client_item_id, identity, content_hash,
             title, category, material_json, status, duplicate_of, revision)
           VALUES (?, 'batch-1', 'fibking', ?, ?, ?, ?, 'testCategory', '{}', 'pending', NULL, 0)`,
        ).bind(
          `20000000-0000-4000-8000-00000000000${index}`,
          `search-${index}`,
          title,
          String(index).repeat(64),
          title,
        ),
      ),
    );
    const titlesFor = async (search: string) =>
      (await listLibraryItems(env.DB, { game: 'fibking', search })).items.map((item) => item.title);

    // 30 CJK characters are 90 bytes: as a LIKE pattern D1 rejects it as too complex.
    expect(await titlesFor(longTitle)).toEqual([longTitle]);
    expect(await titlesFor('秋'.repeat(20))).toEqual([longTitle]);
    expect(await titlesFor('a%b')).toEqual(['a%b']);
    expect(await titlesFor('a_b')).toEqual(['a_b']);
    expect(await titlesFor('a\\b')).toEqual(['a\\b']);
    expect(await titlesFor('mixed CASE')).toEqual(['Mixed Case']);
    // Pins parity with the LIKE it replaced (ASCII-only folding without ICU), not a ban on
    // folding: if D1's lower() ever folds É, update this line rather than the search.
    expect(await titlesFor('élan')).toEqual([]);
  });

  it('builds the undercover definition line from submission material', async () => {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM word_submission_events'),
      env.DB.prepare('DELETE FROM word_submission_actions'),
      env.DB.prepare('DELETE FROM word_submission_control_events'),
      env.DB.prepare('DELETE FROM word_submission_credentials'),
      env.DB.prepare('DELETE FROM word_submission_items'),
      env.DB.prepare('DELETE FROM word_submission_batches'),
      env.DB.prepare('DELETE FROM word_submission_agents'),
      env.DB.prepare(
        `INSERT INTO word_submission_agents (id, name, description, games_json, status, daily_quota, pending_quota, created_at)
         VALUES ('agent-uc', 'Muse', '', '["undercover"]', 'active', 1000, 1000, '2026-01-01T00:00:00.000Z'),
                ('agent-dg', 'Muse', '', '["drawguess"]', 'active', 1000, 1000, '2026-01-01T00:00:00.000Z')`,
      ),
      env.DB.prepare(
        `INSERT INTO word_submission_batches (id, agent_id, game, idempotency_key, request_hash, created_at)
         VALUES ('batch-uc', 'agent-uc', 'undercover', 'key-uc', 'hash-uc', '2026-01-02T00:00:00.000Z'),
                ('batch-dg', 'agent-dg', 'drawguess', 'key-dg', 'hash-dg', '2026-01-02T00:00:00.000Z')`,
      ),
      env.DB.prepare(
        `INSERT INTO word_submission_items (id, batch_id, game, client_item_id, identity, content_hash,
           title, category, material_json, status, duplicate_of, revision)
         VALUES ('20000000-0000-4000-8000-000000000001', 'batch-uc', 'undercover', 'item-uc', '耳机/音箱',
           'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc', '耳机 / 音箱', 'testCategoryF',
           '{"wordA":"耳机","wordB":"音箱","category":"dailyLife","commonTraits":["都是电子设备","都能出声"],"differences":["耳机贴耳私享","音箱外放共享"],"potentialIssues":[]}',
           'pending', NULL, 0)`,
      ),
      env.DB.prepare(
        `INSERT INTO word_submission_items (id, batch_id, game, client_item_id, identity, content_hash,
           title, category, material_json, status, duplicate_of, revision)
         VALUES ('20000000-0000-4000-8000-000000000002', 'batch-dg', 'drawguess', 'item-dg', '大熊猫',
           'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd', '大熊猫', 'testCategoryG',
           '{"word":"大熊猫","category":"animals","difficulty":"easy","potentialIssues":[]}',
           'pending', NULL, 0)`,
      ),
    ]);
    const result = await listLibraryItems(env.DB, { game: 'undercover' });
    expect(result.items).toEqual([
      expect.objectContaining({
        title: '耳机 / 音箱',
        definition: '共性：都是电子设备、都能出声。差异：耳机贴耳私享、音箱外放共享。',
      }),
    ]);
    const drawguess = await listLibraryItems(env.DB, { game: 'drawguess' });
    expect(drawguess.items).toEqual([
      expect.objectContaining({ title: '大熊猫', definition: null }),
    ]);
  });

  it('pages the submission stream with one cursor', async () => {
    // The file-level beforeEach clears candidate tables but not submission
    // tables, so earlier tests' submission rows would leak into this count.
    await env.DB.batch([
      env.DB.prepare('DELETE FROM word_submission_events'),
      env.DB.prepare('DELETE FROM word_submission_actions'),
      env.DB.prepare('DELETE FROM word_submission_control_events'),
      env.DB.prepare('DELETE FROM word_submission_credentials'),
      env.DB.prepare('DELETE FROM word_submission_items'),
      env.DB.prepare('DELETE FROM word_submission_batches'),
      env.DB.prepare('DELETE FROM word_submission_agents'),
      env.DB.prepare(
        `INSERT INTO word_submission_agents (id, name, description, games_json, status, daily_quota, pending_quota, created_at)
         VALUES ('agent-1', 'Muse', '', '["fibking"]', 'active', 1000, 1000, '2026-01-01T00:00:00.000Z')`,
      ),
      env.DB.prepare(
        `INSERT INTO word_submission_batches (id, agent_id, game, idempotency_key, request_hash, created_at)
         VALUES ('batch-1', 'agent-1', 'fibking', 'key-1', 'hash-1', '2026-01-02T00:00:00.000Z')`,
      ),
    ]);
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 35)
       INSERT INTO word_submission_items (id, batch_id, game, client_item_id, identity, content_hash,
         title, category, material_json, status, duplicate_of, revision)
       SELECT '30000000-0000-4000-8000-' || printf('%012d', i), 'batch-1', 'fibking', 'item-' || i, '词' || i,
         'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc', '词' || i, 'testCategory',
         '{"word":"词' || i || '","definition":{"coreMeaning":"含义。","usageNote":"用法。"},"category":"plants","references":[]}',
         'pending', NULL, 0 FROM n`,
    ).run();
    const page1 = await listLibraryItems(env.DB, { game: 'fibking' });
    expect(page1.items).toHaveLength(30);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = await listLibraryItems(env.DB, {
      game: 'fibking',
      cursor: page1.nextCursor ?? undefined,
    });
    expect(page2.items).toHaveLength(5);
    expect(page2.nextCursor).toBeNull();
    const ids = [...page1.items, ...page2.items].map((item) => item.id);
    expect(new Set(ids).size).toBe(35);
  });

  it('serves the submission stream over HTTP and rejects bad input', async () => {
    await seedLibrary();
    await env.DB.prepare(
      `UPDATE word_submission_items SET category = 'testCategoryE'
       WHERE id = '10000000-0000-4000-8000-000000000002'`,
    ).run();
    const ok = await fetchWordsStats('/admin/words/fibking/library-items', ADMIN_TOKEN);
    expect(ok.status).toBe(200);
    const body = await ok.json<{
      items: Array<{ id: string }>;
      totals: unknown;
      nextCursor: string | null;
    }>();
    expect(body.items.map((item) => item.id)).toEqual([
      '10000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000002',
    ]);
    expect(body).not.toHaveProperty('categories');
    expect(body.nextCursor).toBeNull();
    const categoryFiltered = await fetchWordsStats(
      '/admin/words/fibking/library-items?category=testCategory',
      ADMIN_TOKEN,
    );
    expect(
      (await categoryFiltered.json<{ items: Array<{ id: string }> }>()).items.map(
        (item) => item.id,
      ),
    ).toEqual(['10000000-0000-4000-8000-000000000001']);
    expect((await fetchWordsStats('/admin/words/fibking/library-items', null)).status).toBe(401);
    expect((await fetchWordsStats('/admin/words/mahjong/library-items', ADMIN_TOKEN)).status).toBe(
      400,
    );
    expect(
      (await fetchWordsStats('/admin/words/fibking/library-items?status=nope', ADMIN_TOKEN)).status,
    ).toBe(400);
    // An unknown source filter is ignored: the stream is submissions only.
    expect(
      (await fetchWordsStats('/admin/words/fibking/library-items?source=inventory', ADMIN_TOKEN))
        .status,
    ).toBe(200);
    expect(
      (await fetchWordsStats('/admin/words/fibking/library-items?cursor=not-a-cursor', ADMIN_TOKEN))
        .status,
    ).toBe(400);
  });
});
