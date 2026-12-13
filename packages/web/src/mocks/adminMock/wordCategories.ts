/**
 * Local stand-ins for the Worker's admin word-category operations (`platform/wordSupply/
 * categories.ts`), over the mock's sample categories. Refusals carry the Worker's `reason`
 * codes so the admin UI branches the same way against the mock as against the Worker.
 */
import type {
  FibWordSearch,
  GameWordGame,
  WordCategoryChangeCounts,
  WordCategorySummary,
} from '@game-judge/game-engine/product/wordSupply';
import { wordCategoryIdSchema } from '@game-judge/game-engine/product/wordSupply';

import type { AdminMockState, MockWordCategory } from './state';

export class MockCategoryRefusal extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    readonly reason: string,
  ) {
    super(reason);
    this.name = 'MockCategoryRefusal';
  }
}

function submissionsOf(state: AdminMockState, game: GameWordGame) {
  return state.batches.filter((batch) => batch.game === game).flatMap((batch) => batch.items);
}

function find(state: AdminMockState, game: GameWordGame, id: string): MockWordCategory {
  const category = state.categories[game].find((item) => item.id === id);
  if (category === undefined) throw new MockCategoryRefusal(404, 'CATEGORY_NOT_FOUND');
  return category;
}

function assertNameFree(state: AdminMockState, game: GameWordGame, name: string, except?: string) {
  if (state.categories[game].some((item) => item.name === name && item.id !== except))
    throw new MockCategoryRefusal(409, 'CATEGORY_NAME_TAKEN');
}

export function listMockWordCategories(
  state: AdminMockState,
  game: GameWordGame,
): WordCategorySummary[] {
  const submissions = submissionsOf(state, game);
  return state.categories[game].map((category, sortOrder) => ({
    id: wordCategoryIdSchema.parse(category.id),
    name: category.name,
    sortOrder,
    isAdult: category.isAdult,
    activeWords: category.active,
    totalWords: category.active === 0 ? 0 : category.active + 6,
    packs: category.active === 0 ? 0 : 3,
    submissions: submissions.filter((item) => item.category === category.id).length,
    searches: category.searches,
  }));
}

export function createMockWordCategory(state: AdminMockState, game: GameWordGame, name: string) {
  assertNameFree(state, game, name);
  const id = wordCategoryIdSchema.parse(`c${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`);
  state.categories[game].push({
    id,
    name,
    active: 0,
    isAdult: false,
    searches: game === 'fibking' ? [] : null,
  });
  return { id, name };
}

export function renameMockWordCategory(
  state: AdminMockState,
  game: GameWordGame,
  id: string,
  name: string,
) {
  const category = find(state, game, id);
  assertNameFree(state, game, name, id);
  category.name = name;
  return { id: wordCategoryIdSchema.parse(id), name };
}

export function setMockWordCategoryAudience(
  state: AdminMockState,
  game: GameWordGame,
  id: string,
  isAdult: boolean,
) {
  const category = find(state, game, id);
  category.isAdult = isAdult;
  return { id: wordCategoryIdSchema.parse(id), isAdult };
}

export function reorderMockWordCategories(
  state: AdminMockState,
  game: GameWordGame,
  ids: readonly string[],
): void {
  const current = state.categories[game];
  if (ids.length !== current.length || new Set(ids).size !== ids.length)
    throw new MockCategoryRefusal(400, 'CATEGORY_ORDER_INVALID');
  state.categories[game] = ids.map((id) => {
    const category = current.find((item) => item.id === id);
    if (category === undefined) throw new MockCategoryRefusal(400, 'CATEGORY_ORDER_INVALID');
    return category;
  });
}

export function moveMockWords(
  state: AdminMockState,
  game: GameWordGame,
  identities: readonly string[],
  to: string,
): WordCategoryChangeCounts {
  find(state, game, to);
  const items = submissionsOf(state, game).filter((item) => identities.includes(item.identity));
  if (new Set(items.map((item) => item.identity)).size !== new Set(identities).size)
    throw new MockCategoryRefusal(400, 'CATEGORY_WORDS_NOT_FOUND');
  const moving = items.filter((item) => item.category !== to);
  if (moving.some((item) => item.status === 'reviewing'))
    throw new MockCategoryRefusal(409, 'CATEGORY_SUBMISSIONS_REVIEWING');
  for (const item of moving) {
    item.category = to;
    item.revision += 1;
  }
  return { words: moving.length, packs: 0, submissions: moving.length, searches: 0 };
}

export function mergeMockWordCategory(
  state: AdminMockState,
  game: GameWordGame,
  id: string,
  to: string,
): WordCategoryChangeCounts {
  const from = find(state, game, id);
  const target = find(state, game, to);
  if (from === target) throw new MockCategoryRefusal(400, 'CATEGORY_MERGE_INTO_SELF');
  const moving = submissionsOf(state, game).filter((item) => item.category === id);
  if (moving.some((item) => item.status === 'reviewing'))
    throw new MockCategoryRefusal(409, 'CATEGORY_SUBMISSIONS_REVIEWING');
  const summary = listMockWordCategories(state, game).find((item) => item.id === id);
  for (const item of moving) {
    item.category = to;
    item.revision += 1;
  }
  target.active += from.active;
  const searches = from.searches ?? [];
  if (target.searches !== null) target.searches.push(...searches);
  state.categories[game] = state.categories[game].filter((item) => item !== from);
  return {
    words: summary?.totalWords ?? 0,
    packs: summary?.packs ?? 0,
    submissions: moving.length,
    searches: searches.length,
  };
}

export function deleteMockWordCategory(state: AdminMockState, game: GameWordGame, id: string) {
  const category = find(state, game, id);
  const summary = listMockWordCategories(state, game).find((item) => item.id === id);
  if (
    summary === undefined ||
    summary.totalWords + summary.packs + summary.submissions + (summary.searches?.length ?? 0) > 0
  )
    throw new MockCategoryRefusal(409, 'CATEGORY_IN_USE');
  state.categories[game] = state.categories[game].filter((item) => item !== category);
}

export function addMockFibWordSearch(
  state: AdminMockState,
  id: string,
  query: string,
): FibWordSearch {
  const category = find(state, 'fibking', id);
  if (category.searches === null) throw new Error('[FAIL-FAST] fibking category without searches');
  const search = { id: state.nextSearchId, query };
  state.nextSearchId += 1;
  category.searches.push(search);
  return search;
}
