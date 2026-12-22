import {
  GAME_WORD_GAMES,
  wordSubmissionAgentsSchema,
  wordSubmissionAuditSchema,
  wordSubmissionBatchSchema,
  wordSubmissionSettingsSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as z from 'zod/mini';

import { API_BASE_URL } from '@/config/api';
import { adminUserRewardsSchema } from '@/features/admin/model/adminRewards';
import { AdminApiError, parseAdminErrorResponse } from '@/features/admin/services/adminAuth';
import {
  clearAdminCredential,
  writeAdminCredential,
} from '@/features/admin/services/adminCredentialStore';
import {
  parseAdminAIUsageResponse,
  parseAdminAnalyticsResponse,
  parseAdminCountriesResponse,
  parseAdminD1InsightsResponse,
  parseAdminD1UsageResponse,
  parseAdminRequestTrafficResponse,
  parseAdminRoomPlayersResponse,
  parseAdminRoomsResponse,
  parseAdminStatsResponse,
  parseAdminUsersResponse,
  parseGameWordsStatsResponse,
  parseLibraryItemsResponse,
} from '@/features/admin/services/adminResponseCodec';
import {
  addFibWordSearch,
  createWordCategory,
  deleteWordCategory,
  fetchWordCategories,
  mergeWordCategory,
  moveWordsToCategory,
  renameWordCategory,
  reorderWordCategories,
  setWordCategoryAudience,
} from '@/features/admin/services/wordCategoriesApi';
import { maintenanceSchema } from '@/features/maintenance/maintenance';

import { ADMIN_MOCK_PASSWORD, adminMockHandlers, resetAdminMockState } from './handlers';
import { createAdminMockState, getWordStats, listLibraryItems } from './state';
import { mergeMockWordCategory, MockCategoryRefusal, moveMockWords } from './wordCategories';

const server = setupServer(...adminMockHandlers);

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  resetAdminMockState();
  clearAdminCredential();
});

function mockAdminCredential(): void {
  writeAdminCredential(ADMIN_MOCK_PASSWORD);
}
afterAll(() => server.close());

describe('admin mock fixtures', () => {
  it('satisfy the production response decoders and shared word-supply schemas', () => {
    const state = createAdminMockState();
    const firstUser = state.users[0];
    const firstBatch = state.batches[0];

    expect(parseAdminUsersResponse({ users: state.users, nextCursor: null }).users).toHaveLength(4);
    expect(parseAdminCountriesResponse({ countries: ['CN', 'TW', 'US'] }).countries).toHaveLength(
      3,
    );
    expect(
      parseAdminRoomsResponse({
        rooms: state.rooms,
        total: state.rooms.length,
        page: 1,
        limit: 50,
      }).rooms,
    ).toHaveLength(4);
    expect(
      parseAdminRoomPlayersResponse({ players: Object.values(state.roomPlayers).flat() }).players,
    ).toHaveLength(10);
    expect(parseAdminStatsResponse(state.stats).registered).toBeGreaterThan(0);
    expect(parseAdminD1UsageResponse(state.d1Usage).rowsRead).toBeGreaterThan(0);
    expect(parseAdminD1InsightsResponse(state.d1Insights).queries).toHaveLength(3);
    expect(parseAdminAnalyticsResponse(state.analytics).countries).toHaveLength(3);
    expect(parseAdminAIUsageResponse(state.aiUsage).providers).toHaveLength(2);
    expect(parseAdminRequestTrafficResponse(state.requestTraffic).http.routes).toHaveLength(3);
    expect(maintenanceSchema.parse(state.maintenance).enabled).toBe(false);
    if (firstUser === undefined) throw new Error('Admin mock has no sample user');
    expect(adminUserRewardsSchema.parse(state.rewards[firstUser.id])).toBeDefined();
    expect(wordSubmissionAgentsSchema.parse({ agents: state.agents }).agents).toHaveLength(3);

    for (const game of GAME_WORD_GAMES) {
      expect(parseGameWordsStatsResponse(getWordStats(state, game)).game).toBe(game);
      expect(parseLibraryItemsResponse(listLibraryItems(state, game)).game).toBe(game);
    }

    if (firstBatch === undefined) throw new Error('Admin mock has no sample batch');
    expect(wordSubmissionBatchSchema.parse(firstBatch).items).toHaveLength(1);
    for (const batch of state.batches.slice(1)) wordSubmissionBatchSchema.parse(batch);
    expect(z.array(wordSubmissionAuditSchema).parse(state.audit)).toHaveLength(7);
  });

  it('returns strict library responses and filters by exact category in admin-mock', () => {
    const state = createAdminMockState();
    const allItems = listLibraryItems(state, 'drawguess');
    const category = allItems.items[0]?.category;
    if (category === undefined) throw new Error('Admin mock has no sample word items');

    const filtered = listLibraryItems(state, 'drawguess', undefined, undefined, category);
    expect(filtered).not.toHaveProperty('categories');
    expect(parseLibraryItemsResponse(filtered).items).toHaveLength(filtered.items.length);
    expect(filtered.items.length).toBeGreaterThan(0);
    expect(filtered.items.every((item) => item.category === category)).toBe(true);
  });

  it('retains zero-inventory categories and lists stats in category order', () => {
    const state = createAdminMockState();
    for (const game of GAME_WORD_GAMES) {
      const categories = getWordStats(state, game).categories;
      expect(categories.some(({ active }) => active === 0)).toBe(true);
      expect(categories.some(({ active }) => active > 0)).toBe(true);
      expect(categories.map(({ id }) => id)).toEqual(state.categories[game].map(({ id }) => id));
    }
  });

  it('serves the category management routes against its own sample categories', async () => {
    mockAdminCredential();
    const created = await createWordCategory('drawguess', '本地新建');
    expect(created.id).toMatch(/^c[a-z0-9]{10}$/);
    const listed = await fetchWordCategories('drawguess');
    expect(listed.at(-1)).toMatchObject({ id: created.id, activeWords: 0, searches: null });

    await expect(createWordCategory('drawguess', '本地新建')).rejects.toEqual(
      new AdminApiError(409, 'CATEGORY_NAME_TAKEN'),
    );
    expect(await renameWordCategory('drawguess', created.id, '本地改名')).toEqual({
      id: created.id,
      name: '本地改名',
    });
    expect(await setWordCategoryAudience('drawguess', created.id, true)).toEqual({
      id: created.id,
      isAdult: true,
    });
    expect((await fetchWordCategories('drawguess')).at(-1)).toMatchObject({ isAdult: true });
    const ids = listed.map(({ id }) => id).toReversed();
    await reorderWordCategories('drawguess', ids);
    expect((await fetchWordCategories('drawguess')).map(({ id }) => id)).toEqual(ids);

    const [used] = listed;
    if (used === undefined) throw new Error('Admin mock has no drawguess categories');
    await expect(deleteWordCategory('drawguess', used.id)).rejects.toEqual(
      new AdminApiError(409, 'CATEGORY_IN_USE'),
    );
    await mergeWordCategory('drawguess', used.id, created.id);
    expect((await fetchWordCategories('drawguess')).map(({ id }) => id)).not.toContain(used.id);

    const fib = (await fetchWordCategories('fibking')).find(({ activeWords }) => activeWords === 0);
    if (fib === undefined) throw new Error('Admin mock has no empty fibking category');
    expect(fib.searches).toEqual([]);
    const search = await addFibWordSearch(fib.id, '本地 搜索');
    expect(
      (await fetchWordCategories('fibking')).find(({ id }) => id === fib.id)?.searches,
    ).toEqual([search]);
    await deleteWordCategory('fibking', fib.id).catch((error: unknown) => {
      expect(error).toEqual(new AdminApiError(409, 'CATEGORY_IN_USE'));
    });
  });

  it('moves submissions by inventory identity', async () => {
    mockAdminCredential();
    const state = createAdminMockState();
    const [item] = listLibraryItems(state, 'drawguess').items;
    if (item === undefined) throw new Error('Admin mock has no drawguess submissions');
    const target = (await fetchWordCategories('drawguess')).find(({ id }) => id !== item.category);
    if (target === undefined) throw new Error('Admin mock has a single drawguess category');
    expect(await moveWordsToCategory('drawguess', [item.identity], target.id)).toMatchObject({
      submissions: 1,
    });
    await expect(moveWordsToCategory('drawguess', ['missing'], target.id)).rejects.toEqual(
      new AdminApiError(400, 'CATEGORY_WORDS_NOT_FOUND'),
    );
  });

  it('refuses moving or merging a submission under review with 409, like the Worker', () => {
    const state = createAdminMockState();
    const item = state.batches.find((batch) => batch.game === 'drawguess')?.items[0];
    if (item === undefined) throw new Error('Admin mock has no drawguess submissions');
    item.status = 'reviewing';
    const target = state.categories.drawguess.find(({ id }) => id !== item.category);
    if (target === undefined) throw new Error('Admin mock has a single drawguess category');
    const refusalOf = (run: () => unknown): unknown => {
      try {
        run();
      } catch (error) {
        return error;
      }
      throw new Error('expected a refusal');
    };
    const reviewing = { status: 409, reason: 'CATEGORY_SUBMISSIONS_REVIEWING' };
    for (const run of [
      () => moveMockWords(state, 'drawguess', [item.identity], target.id),
      () => mergeMockWordCategory(state, 'drawguess', item.category, target.id),
    ]) {
      const error = refusalOf(run);
      expect(error).toBeInstanceOf(MockCategoryRefusal);
      expect(error).toMatchObject(reviewing);
    }
    expect(item.category).not.toBe(target.id);
  });

  it('authenticates with the local password and returns a visible error for unimplemented APIs', async () => {
    const session = await fetch(`${API_BASE_URL}/admin/session`, {
      headers: { 'X-Admin-Token': ADMIN_MOCK_PASSWORD },
    });
    expect(session.status).toBe(200);

    const settings = await fetch(`${API_BASE_URL}/admin/word-submissions/settings`, {
      headers: { 'X-Admin-Token': ADMIN_MOCK_PASSWORD },
    });
    expect(wordSubmissionSettingsSchema.parse(await settings.json()).pending).toBe(2);

    const unauthorized = await fetch(`${API_BASE_URL}/admin/users`);
    expect(unauthorized.status).toBe(401);

    const unimplemented = await fetch(`${API_BASE_URL}/admin/not-implemented`, {
      headers: { 'X-Admin-Token': ADMIN_MOCK_PASSWORD },
    });
    expect(unimplemented.status).toBe(501);
    expect(parseAdminErrorResponse(await unimplemented.json())).toContain('/admin/not-implemented');
  });

  it('keeps supported writes in the in-memory admin state', async () => {
    const headers = {
      'Content-Type': 'application/json',
      'X-Admin-Token': ADMIN_MOCK_PASSWORD,
    };
    const updated = await fetch(`${API_BASE_URL}/admin/word-submissions/settings`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ accepting: false }),
    });
    expect(wordSubmissionSettingsSchema.parse(await updated.json()).accepting).toBe(false);

    const reread = await fetch(`${API_BASE_URL}/admin/word-submissions/settings`, {
      headers: { 'X-Admin-Token': ADMIN_MOCK_PASSWORD },
    });
    expect(wordSubmissionSettingsSchema.parse(await reread.json()).accepting).toBe(false);
  });

  it('accepts the load-timing beacon without contacting a Worker', async () => {
    const response = await fetch(`${API_BASE_URL}/telemetry/load-timing`, {
      method: 'POST',
      body: '{}',
    });
    expect(response.status).toBe(204);
  });
});
