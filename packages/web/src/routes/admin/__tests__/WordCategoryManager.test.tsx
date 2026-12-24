import { wordCategoryIdSchema } from '@game-judge/game-engine/product/wordSupply';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AdminApiError } from '@/features/admin/services/adminAuth';
import {
  addFibWordSearch,
  type AdminWordCategory,
  createWordCategory,
  deleteWordCategory,
  fetchWordCategories,
  mergeWordCategory,
  renameWordCategory,
  setWordCategoryAudience,
} from '@/features/admin/services/wordCategoriesApi';
import { showAlert } from '@/utils/alert';

import { WordCategoryManager } from '../words/WordCategoryManager';

vi.mock('@/features/admin/services/wordCategoriesApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/admin/services/wordCategoriesApi')>()),
  fetchWordCategories: vi.fn(),
  createWordCategory: vi.fn(),
  renameWordCategory: vi.fn(),
  reorderWordCategories: vi.fn(),
  mergeWordCategory: vi.fn(),
  deleteWordCategory: vi.fn(),
  addFibWordSearch: vi.fn(),
  setWordCategoryAudience: vi.fn(),
}));
const { warn } = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  // Only warn is observed; every other level still goes to the real logger.
  return {
    ...actual,
    log: { ...actual.log, extend: (module: string) => ({ ...actual.log.extend(module), warn }) },
  };
});
vi.mock('@/utils/alert', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alert')>()),
  showAlert: vi.fn(),
}));

function category(
  id: string,
  name: string,
  fields: Partial<
    Pick<
      AdminWordCategory,
      'activeWords' | 'totalWords' | 'packs' | 'submissions' | 'isAdult' | 'searches'
    >
  > = {},
): AdminWordCategory {
  return {
    id: wordCategoryIdSchema.parse(id),
    name,
    sortOrder: 0,
    isAdult: fields.isAdult ?? false,
    activeWords: fields.activeWords ?? fields.totalWords ?? 0,
    totalWords: fields.totalWords ?? 0,
    packs: fields.packs ?? 0,
    submissions: fields.submissions ?? 0,
    searches: fields.searches ?? null,
  };
}

// Two of its three words are active: the row shows both counts apart.
const used = category('sampleUsed', '有词的分类', { activeWords: 2, totalWords: 3, packs: 1 });
const empty = category('sampleEmpty', '空分类');
const adult = category('sampleAdult', '夜店酒后', { totalWords: 20, isAdult: true });

function mount(game: 'drawguess' | 'fibking' = 'drawguess') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordCategoryManager
        game={game}
        open
        onExitComplete={() => undefined}
        onClose={() => undefined}
      />
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), client };
}

/** The row's one press, found by its name (the category's, plus 成人 on an adult one). */
function row(name: string) {
  return screen.findByRole('button', { name });
}

/**
 * The subpage titled `title`. The list under a subpage is hidden by the sheet's CSS, which jsdom
 * does not apply, so queries that the list could also answer are scoped to the subpage.
 */
async function subpage(title: string | RegExp) {
  const heading = await screen.findByRole('heading', { level: 2, name: title });
  const section = heading.closest('section');
  if (section === null) throw new Error(`subpage「${String(title)}」has no section`);
  return within(section);
}

/** Opens a category's detail from its row. */
async function openDetail(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await row(name));
  return subpage(name.replace(/ 成人$/, ''));
}

/** Presses the confirm key of the last alert the panel raised. */
function confirmLastAlert() {
  const keys = vi.mocked(showAlert).mock.lastCall?.[2];
  if (keys === undefined || keys.kind !== 'confirm') throw new Error('no confirming alert');
  keys.confirm.onPress();
}

/** Lists in turn for each fetch: the old list twice (mount, the command's refetch), then `next`. */
function listsThen(old: AdminWordCategory[], next: AdminWordCategory[]) {
  vi.mocked(fetchWordCategories)
    .mockResolvedValueOnce(old)
    .mockResolvedValueOnce(old)
    .mockResolvedValue(next);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchWordCategories).mockResolvedValue([used, empty, adult]);
});

describe('word category manager list', () => {
  it('makes each row one entry named by the category, its counts the description', async () => {
    mount();
    const press = await row('有词的分类');
    expect(press).toHaveAccessibleDescription('在库 2 · 3 个词');
    expect(within(press).queryByText('成人')).toBeNull();
    // The handle carries the list's drag marker (touch-action / user-select live on it).
    expect(screen.getByRole('button', { name: '拖动「空分类」排序' })).toHaveAttribute(
      'data-sortable-handle',
    );
    // No row keys: the actions live in the detail.
    expect(screen.queryByRole('button', { name: '删除' })).toBeNull();
    expect(screen.queryByRole('button', { name: '改名' })).toBeNull();
  });

  it('badges only an adult category, and names its row with 成人', async () => {
    mount();
    const press = await row('夜店酒后 成人');
    expect(within(press).getByText('成人')).toBeVisible();
    expect(screen.getAllByText('成人')).toHaveLength(1);
  });

  it('creates a category from its name alone', async () => {
    vi.mocked(createWordCategory).mockResolvedValue({
      id: wordCategoryIdSchema.parse('cabc123def4'),
      name: '新分类',
    });
    const { user } = mount();
    await row('空分类');
    await user.click(screen.getByRole('button', { name: '新建分类' }));
    await user.type(screen.getByRole('textbox', { name: '名字' }), '新分类');
    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(createWordCategory).toHaveBeenCalledWith('drawguess', '新分类'));
  });

  it('shows a refused name by its reason', async () => {
    vi.mocked(createWordCategory).mockRejectedValue(new AdminApiError(409, 'CATEGORY_NAME_TAKEN'));
    const { user } = mount();
    await row('空分类');
    await user.click(screen.getByRole('button', { name: '新建分类' }));
    await user.type(screen.getByRole('textbox', { name: '名字' }), '空分类');
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByText('已有同名分类')).toBeVisible();
  });

  it('shows a refusal reason it has no copy for as the reason itself', async () => {
    vi.mocked(createWordCategory).mockRejectedValue(new AdminApiError(400, 'CATEGORY_NEW_REASON'));
    const { user } = mount();
    await row('空分类');
    await user.click(screen.getByRole('button', { name: '新建分类' }));
    await user.type(screen.getByRole('textbox', { name: '名字' }), '新理由');
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('CATEGORY_NEW_REASON');
  });

  it('refuses a blank name without a request', async () => {
    const { user } = mount();
    await row('空分类');
    await user.click(screen.getByRole('button', { name: '新建分类' }));
    await user.type(screen.getByRole('textbox', { name: '名字' }), '   ');
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(createWordCategory).not.toHaveBeenCalled();
  });
});

describe('word category detail', () => {
  it('lists every reference in the detail', async () => {
    const { user } = mount();
    const detail = await openDetail(user, '有词的分类');
    // The counts are a list, one item per count; the dots between them are CSS, not text.
    const counts = detail.getByRole('list');
    // Explicit: Safari drops the implicit role of a `list-style: none` list, jsdom does not.
    expect(counts).toHaveAttribute('role', 'list');
    expect(
      within(counts)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['在库 2', '3 个词', '1 个包']);
    expect(counts.textContent).not.toContain('·');
  });

  it('marks a category adult, holding its key in flight, and shows the refetched state', async () => {
    let finish: () => void = () => undefined;
    vi.mocked(setWordCategoryAudience).mockReturnValue(
      new Promise((resolve) => {
        finish = () => resolve({ id: empty.id, isAdult: true });
      }),
    );
    const { user } = mount();
    const detail = await openDetail(user, '空分类');
    expect(detail.queryByText('成人')).toBeNull();
    await user.click(detail.getByRole('button', { name: '标为成人' }));
    expect(setWordCategoryAudience).toHaveBeenCalledWith('drawguess', 'sampleEmpty', true);
    expect(detail.getByRole('button', { name: /标为成人/ })).toHaveAttribute('aria-busy', 'true');
    vi.mocked(fetchWordCategories).mockResolvedValue([used, { ...empty, isAdult: true }, adult]);
    await act(async () => finish());
    expect(await detail.findByRole('button', { name: '取消成人' })).toBeVisible();
    expect(detail.getByText('成人')).toBeVisible();
    // The list badges the category too, and names its row with 成人.
    expect(await row('空分类 成人')).toBeInTheDocument();
  });

  it('unmarks an adult category', async () => {
    vi.mocked(setWordCategoryAudience).mockResolvedValue({ id: adult.id, isAdult: false });
    const { user } = mount();
    await openDetail(user, '夜店酒后 成人');
    await user.click(screen.getByRole('button', { name: '取消成人' }));
    await waitFor(() =>
      expect(setWordCategoryAudience).toHaveBeenCalledWith('drawguess', 'sampleAdult', false),
    );
  });

  it('shows a refused adult mark as an alert', async () => {
    vi.mocked(setWordCategoryAudience).mockRejectedValue(
      new AdminApiError(404, 'CATEGORY_NOT_FOUND'),
    );
    const { user } = mount();
    await openDetail(user, '空分类');
    await user.click(screen.getByRole('button', { name: '标为成人' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('分类已不存在，请刷新');
  });

  it('has a search-query section only for fibking', async () => {
    const searched = category('sampleSearched', '只有搜索词', {
      searches: [{ id: 0, query: '查询' }],
    });
    vi.mocked(fetchWordCategories).mockResolvedValue([searched]);
    const fib = mount('fibking');
    await openDetail(fib.user, '只有搜索词');
    expect(screen.getByRole('heading', { name: '搜索词' })).toBeVisible();
    expect(screen.getByText('查询')).toBeVisible();
  });

  it('has no search-query section for the other games', async () => {
    const { user } = mount();
    await openDetail(user, '有词的分类');
    expect(screen.queryByRole('heading', { name: '搜索词' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: '新搜索词' })).toBeNull();
  });

  it('counts search queries as references', async () => {
    const searched = category('sampleSearched', '只有搜索词', {
      searches: [{ id: 0, query: '查询' }],
    });
    vi.mocked(fetchWordCategories).mockResolvedValue([searched]);
    const { user } = mount('fibking');
    await openDetail(user, '只有搜索词');
    await user.click(screen.getByRole('button', { name: '删除' }));
    expect(showAlert).toHaveBeenCalledWith('「只有搜索词」不能删除', '还有 0 个词 · 1 条搜索词。');
    expect(deleteWordCategory).not.toHaveBeenCalled();
  });

  it('adds a search query, trimmed, and sends no blank one', async () => {
    vi.mocked(addFibWordSearch).mockResolvedValue({ id: 1, query: '新查询' });
    const searched = category('sampleSearched', '搜索词分类', { searches: [] });
    vi.mocked(fetchWordCategories).mockResolvedValue([searched]);
    const { user } = mount('fibking');
    await openDetail(user, '搜索词分类');
    const field = screen.getByRole('textbox', { name: '新搜索词' });
    await user.type(field, '   ');
    await user.click(screen.getByRole('button', { name: '添加' }));
    expect(addFibWordSearch).not.toHaveBeenCalled();
    await user.clear(field);
    await user.type(field, ' 新查询 ');
    await user.click(screen.getByRole('button', { name: '添加' }));
    await waitFor(() => expect(addFibWordSearch).toHaveBeenCalledWith('sampleSearched', '新查询'));
  });

  it('asks before leaving with an unsent search query', async () => {
    const searched = category('sampleSearched', '搜索词分类', { searches: [] });
    vi.mocked(fetchWordCategories).mockResolvedValue([searched]);
    const { user } = mount('fibking');
    await openDetail(user, '搜索词分类');
    await user.type(screen.getByRole('textbox', { name: '新搜索词' }), '草稿');
    await user.click(screen.getByRole('button', { name: '返回' }));
    expect(vi.mocked(showAlert).mock.lastCall?.[0]).toBe('放弃修改？');
    expect(screen.getByRole('heading', { level: 2, name: '搜索词分类' })).toBeVisible();
  });

  it('pushes rename over the detail, and back returns to the detail', async () => {
    vi.mocked(renameWordCategory).mockResolvedValue({ id: used.id, name: '有词的分类' });
    const { user } = mount();
    await openDetail(user, '有词的分类');
    await user.click(screen.getByRole('button', { name: '改名' }));
    expect(await screen.findByRole('heading', { name: '改名「有词的分类」' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: '返回' }));
    expect(await screen.findByRole('heading', { level: 2, name: '有词的分类' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: '改名「有词的分类」' })).toBeNull();
  });

  it('names the references instead of deleting a category in use', async () => {
    const { user } = mount();
    await openDetail(user, '有词的分类');
    await user.click(screen.getByRole('button', { name: '删除' }));
    expect(showAlert).toHaveBeenCalledWith('「有词的分类」不能删除', '还有 3 个词 · 1 个包。');
    expect(deleteWordCategory).not.toHaveBeenCalled();
  });
});

describe('leaving the detail after a delete or merge', () => {
  it('stays until the refetched list drops the category, then focuses the next row', async () => {
    vi.mocked(deleteWordCategory).mockResolvedValue({ success: true });
    listsThen([used, empty, adult], [used, adult]);
    const { user, client } = mount();
    await openDetail(user, '空分类');
    await user.click(screen.getByRole('button', { name: '删除' }));
    confirmLastAlert();
    await waitFor(() => expect(fetchWordCategories).toHaveBeenCalledTimes(2));
    // The command's refetch still has the row: the detail stays.
    expect(screen.getByRole('heading', { level: 2, name: '空分类' })).toBeVisible();
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(screen.queryByRole('heading', { name: '空分类' })).toBeNull());
    expect(deleteWordCategory).toHaveBeenCalledWith('drawguess', 'sampleEmpty');
    expect(document.activeElement).toBe(await row('夜店酒后 成人'));
    expect(warn).not.toHaveBeenCalled();
  });

  it('focuses the row above when the last row is deleted', async () => {
    vi.mocked(deleteWordCategory).mockResolvedValue({ success: true });
    const tail = category('sampleTail', '末尾空分类');
    listsThen([used, tail], [used]);
    const { user, client } = mount();
    await openDetail(user, '末尾空分类');
    await user.click(screen.getByRole('button', { name: '删除' }));
    confirmLastAlert();
    await waitFor(() => expect(fetchWordCategories).toHaveBeenCalledTimes(2));
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(document.activeElement).toHaveAccessibleName('有词的分类'));
  });

  it('focuses 新建分类 when the deleted category was the only one', async () => {
    vi.mocked(deleteWordCategory).mockResolvedValue({ success: true });
    listsThen([empty], []);
    const { user, client } = mount();
    await openDetail(user, '空分类');
    await user.click(screen.getByRole('button', { name: '删除' }));
    confirmLastAlert();
    await waitFor(() => expect(fetchWordCategories).toHaveBeenCalledTimes(2));
    await act(() => client.invalidateQueries());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '新建分类' })),
    );
  });

  it('keeps the detail on a failed delete, the alert above its keys, and logs the failure', async () => {
    vi.mocked(deleteWordCategory).mockRejectedValue(new AdminApiError(409, 'CATEGORY_IN_USE'));
    const { user, client } = mount();
    await openDetail(user, '空分类');
    await user.click(screen.getByRole('button', { name: '删除' }));
    confirmLastAlert();
    expect(await screen.findByRole('alert')).toHaveTextContent('分类里还有内容，先合并到其他分类');
    const durationMs: unknown = expect.any(Number);
    expect(warn.mock.calls).toStrictEqual([
      ['submit key rejected; the group is free again', { scope: '分类详情', durationMs }],
    ]);
    expect(screen.getByRole('button', { name: '删除' })).toBeEnabled();
    // The failed delete left no landing behind: a later removal from elsewhere is logged.
    vi.mocked(fetchWordCategories).mockResolvedValue([used, adult]);
    await act(() => client.invalidateQueries());
    await waitFor(() =>
      expect(warn).toHaveBeenCalledWith('Category left the list while its detail was open', {
        game: 'drawguess',
        categoryId: 'sampleEmpty',
      }),
    );
  });

  it('merges into the picked category, staying on the merge step until the list drops it', async () => {
    vi.mocked(mergeWordCategory).mockResolvedValue({
      words: 3,
      packs: 1,
      submissions: 0,
      searches: 0,
    });
    listsThen([used, empty, adult], [empty, adult]);
    const { user, client } = mount();
    await openDetail(user, '有词的分类');
    await user.click(screen.getByRole('button', { name: '合并到…' }));
    await user.click(
      (await subpage('把「有词的分类」合并到…')).getByRole('button', { name: /^空分类/ }),
    );
    await user.click(screen.getByRole('button', { name: '合并' }));
    expect(vi.mocked(showAlert).mock.lastCall?.[0]).toBe('把「有词的分类」合并到「空分类」？');
    confirmLastAlert();
    await waitFor(() => expect(fetchWordCategories).toHaveBeenCalledTimes(2));
    expect(mergeWordCategory).toHaveBeenCalledWith('drawguess', 'sampleUsed', 'sampleEmpty');
    // Not back on the detail first: the merge step stays on top until the list drops the source.
    expect(screen.getByRole('heading', { name: '把「有词的分类」合并到…' })).toBeVisible();
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(screen.queryByRole('heading', { name: /有词的分类/ })).toBeNull());
    expect(document.activeElement).toBe(await row('空分类'));
  });

  it('logs and focuses 新建分类 when the landing row is not in the list', async () => {
    vi.mocked(mergeWordCategory).mockResolvedValue({
      words: 3,
      packs: 1,
      submissions: 0,
      searches: 0,
    });
    // The target is gone too by the time the list refetches.
    listsThen([used, empty, adult], [adult]);
    const { user, client } = mount();
    await openDetail(user, '有词的分类');
    await user.click(screen.getByRole('button', { name: '合并到…' }));
    await user.click(
      (await subpage('把「有词的分类」合并到…')).getByRole('button', { name: /^空分类/ }),
    );
    await user.click(screen.getByRole('button', { name: '合并' }));
    confirmLastAlert();
    await waitFor(() => expect(fetchWordCategories).toHaveBeenCalledTimes(2));
    await act(() => client.invalidateQueries());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '新建分类' })),
    );
    expect(warn).toHaveBeenCalledWith('Focus target row is not in the list', {
      game: 'drawguess',
      categoryId: 'sampleEmpty',
    });
  });

  it('logs and leaves to 新建分类 when the category is removed elsewhere', async () => {
    const { user, client } = mount();
    await openDetail(user, '空分类');
    vi.mocked(fetchWordCategories).mockResolvedValue([used, adult]);
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(screen.queryByRole('heading', { name: '空分类' })).toBeNull());
    expect(warn).toHaveBeenCalledWith('Category left the list while its detail was open', {
      game: 'drawguess',
      categoryId: 'sampleEmpty',
    });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '新建分类' }));
  });
});
