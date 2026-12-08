import { wordCategoryIdSchema } from '@game-judge/game-engine/product/wordSupply';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AdminApiError } from '@/features/admin/services/adminAuth';
import {
  type AdminWordCategory,
  createWordCategory,
  deleteWordCategory,
  fetchWordCategories,
  mergeWordCategory,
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
}));
vi.mock('@/utils/alert', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alert')>()),
  showAlert: vi.fn(),
}));

function category(
  id: string,
  name: string,
  counts: Partial<Pick<AdminWordCategory, 'totalWords' | 'packs' | 'submissions'>> = {},
): AdminWordCategory {
  return {
    id: wordCategoryIdSchema.parse(id),
    name,
    sortOrder: 0,
    activeWords: counts.totalWords ?? 0,
    totalWords: counts.totalWords ?? 0,
    packs: counts.packs ?? 0,
    submissions: counts.submissions ?? 0,
    searches: null,
  };
}

const used = category('sampleUsed', '有词的分类', { totalWords: 3, packs: 1 });
const empty = category('sampleEmpty', '空分类');

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WordCategoryManager
        game="drawguess"
        open
        onExitComplete={() => undefined}
        onClose={() => undefined}
      />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

/** Presses the confirm key of the last alert the panel raised. */
function confirmLastAlert() {
  const keys = vi.mocked(showAlert).mock.lastCall?.[2];
  if (keys === undefined || keys.kind !== 'confirm') throw new Error('no confirming alert');
  keys.confirm.onPress();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchWordCategories).mockResolvedValue([used, empty]);
});

describe('word category manager', () => {
  it('lists every category with what still references it', async () => {
    mount();
    const row = await screen.findByRole('article', { name: '有词的分类' });
    // One line of counts, each count its own unit so a line never breaks inside one.
    const counts = within(row).getByText('3 个词').parentElement;
    expect(counts?.textContent).toBe('在库 3 · 3 个词 · 1 个包');
    expect(Array.from(counts?.children ?? [], (unit) => [unit.tagName, unit.textContent])).toEqual([
      ['SPAN', '在库 3'],
      ['SPAN', '3 个词'],
      ['SPAN', '1 个包'],
    ]);
    // The handle carries the list's drag marker (touch-action / user-select live on it).
    expect(screen.getByRole('button', { name: '拖动「空分类」排序' })).toHaveAttribute(
      'data-sortable-handle',
    );
  });

  it('creates a category from its name alone', async () => {
    vi.mocked(createWordCategory).mockResolvedValue({
      id: wordCategoryIdSchema.parse('cabc123def4'),
      name: '新分类',
    });
    const user = mount();
    await screen.findByRole('article', { name: '空分类' });
    await user.click(screen.getByRole('button', { name: '新建分类' }));
    await user.type(screen.getByRole('textbox', { name: '名字' }), '新分类');
    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(createWordCategory).toHaveBeenCalledWith('drawguess', '新分类'));
  });

  it('shows a refused name by its reason', async () => {
    vi.mocked(createWordCategory).mockRejectedValue(new AdminApiError(409, 'CATEGORY_NAME_TAKEN'));
    const user = mount();
    await screen.findByRole('article', { name: '空分类' });
    await user.click(screen.getByRole('button', { name: '新建分类' }));
    await user.type(screen.getByRole('textbox', { name: '名字' }), '空分类');
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByText('已有同名分类')).toBeVisible();
  });

  it('names the references instead of deleting a category in use', async () => {
    const user = mount();
    const row = await screen.findByRole('article', { name: '有词的分类' });
    await user.click(within(row).getByRole('button', { name: '删除' }));
    expect(showAlert).toHaveBeenCalledWith('「有词的分类」不能删除', '还有 3 个词 · 1 个包。');
    expect(deleteWordCategory).not.toHaveBeenCalled();
  });

  it('deletes an empty category after the confirmation', async () => {
    vi.mocked(deleteWordCategory).mockResolvedValue({ success: true });
    const user = mount();
    const row = await screen.findByRole('article', { name: '空分类' });
    await user.click(within(row).getByRole('button', { name: '删除' }));
    confirmLastAlert();
    await waitFor(() =>
      expect(deleteWordCategory).toHaveBeenCalledWith('drawguess', 'sampleEmpty'),
    );
  });

  it('merges into the picked category after the confirmation', async () => {
    vi.mocked(mergeWordCategory).mockResolvedValue({
      words: 3,
      packs: 1,
      submissions: 0,
      searches: 0,
    });
    const user = mount();
    const row = await screen.findByRole('article', { name: '有词的分类' });
    await user.click(within(row).getByRole('button', { name: '合并到…' }));
    await user.click(await screen.findByRole('button', { name: /^空分类/ }));
    await user.click(screen.getByRole('button', { name: '合并' }));
    expect(vi.mocked(showAlert).mock.lastCall?.[0]).toBe('把「有词的分类」合并到「空分类」？');
    confirmLastAlert();
    await waitFor(() =>
      expect(mergeWordCategory).toHaveBeenCalledWith('drawguess', 'sampleUsed', 'sampleEmpty'),
    );
  });
});
