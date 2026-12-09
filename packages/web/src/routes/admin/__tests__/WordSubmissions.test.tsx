import type {
  GameWordsStats,
  WordLibraryItem,
  WordSubmissionAgent,
  WordSubmissionBatch,
  WordSubmissionItem,
  WordSubmissionSettings,
} from '@game-judge/game-engine/product/wordSupply';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { fetchGameWordsStats, fetchLibraryItems } from '@/features/admin/services/adminApi';
import { wordSubmissionsApi } from '@/features/admin/services/wordSubmissionsApi';
import { showAlert } from '@/utils/alert';
import { handleError } from '@/utils/errorPipeline';

import { SubmissionAgentsPage } from '../words/SubmissionAgents';
import { UnifiedLibrary } from '../words/UnifiedLibrary';

vi.mock('@/features/admin/services/adminApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/admin/services/adminApi')>()),
  fetchGameWordsStats: vi.fn(),
  fetchLibraryItems: vi.fn(),
}));
vi.mock('@/features/admin/services/wordSubmissionsApi', () => ({
  wordSubmissionsApi: {
    settings: vi.fn(),
    setAccepting: vi.fn(),
    agents: vi.fn(),
    createAgent: vi.fn(),
    updateAgent: vi.fn(),
    deleteAgent: vi.fn(),
    rotate: vi.fn(),
    setAgentStatus: vi.fn(),
    batch: vi.fn(),
    audit: vi.fn(),
    action: vi.fn(),
    dispatch: vi.fn(),
  },
}));
vi.mock('@/utils/errorPipeline', () => ({ handleError: vi.fn() }));
vi.mock('@/utils/alert', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alert')>()),
  showAlert: vi.fn(),
}));

const settings: WordSubmissionSettings = {
  accepting: true,
  pending: 4,
  pendingLimit: 5000,
  awaitingReview: 1,
  awaitingPublication: 1,
  failed: 1,
  published: 1,
  submittedToday: 9,
  dailyLimit: 1000,
  modelBudget: {
    dailyUsed: 0,
    monthlyUsed: 0,
    byOperation: {
      generation: { dailyUsed: 0, monthlyUsed: 0 },
      review: { dailyUsed: 0, monthlyUsed: 0 },
    },
  },
};
function candidate(status: WordSubmissionItem['status'], index: number): WordSubmissionItem {
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    clientItemId: `item-${index}`,
    identity: `word-${index}`,
    title: `词语${index}`,
    contentHash: 'a'.repeat(64),
    category: 'animals',
    content: { word: `词语${index}` },
    status,
    duplicateOf: null,
    reviewId: null,
    reviewVersion: '1',
    reviewModel: 'test-model',
    review: {
      passed: status !== 'rejected',
      canOverride: true,
      reason: '独立结论',
      checks: { isAppropriate: true },
      details: {},
    },
    failure: null,
    approvalReason: null,
    revision: 1,
  };
}
const batch: WordSubmissionBatch = {
  id: '10000000-0000-4000-8000-000000000001',
  game: 'drawguess',
  agentId: '20000000-0000-4000-8000-000000000001',
  agentName: 'Muse',
  createdAt: '2026-11-13T00:00:00.000Z',
  items: (
    [
      'pending',
      'passed',
      'rejected',
      'failed',
      'reviewing',
      'published',
      'dismissed',
      'unpublished',
      'duplicate',
      'approved',
    ] as const
  ).map(candidate),
};
const libraryItems: WordLibraryItem[] = batch.items.map((entry) => ({
  id: entry.id,
  identity: entry.identity,
  batchId: batch.id,
  agentName: 'Muse',
  game: 'drawguess',
  title: entry.title,
  category: entry.category,
  definition: null,
  createdAt: batch.createdAt,
  status: entry.status,
  duplicateOf: entry.duplicateOf,
  contentHash: entry.contentHash,
  revision: entry.revision,
}));
const authorization: WordSubmissionAgent = {
  id: batch.agentId,
  name: 'Muse',
  description: '个人词库助手',
  games: ['drawguess'],
  status: 'active',
  dailyQuota: 100,
  pendingQuota: 200,
  pending: 2,
  submittedToday: 3,
  createdAt: batch.createdAt,
  credential: {
    id: '30000000-0000-4000-8000-000000000001',
    prefix: 'wst_test',
    expiresAt: '2026-12-13T00:00:00.000Z',
    revokedAt: null,
  },
};
const stats: GameWordsStats = {
  game: 'drawguess',
  supplyEnabled: true,
  reviewDecisions: [],
  reviewCheckStats: [],
  queryLeaderboard: [],
  tavilyRequestsUsed: null,
  tavilyMonthlyQuota: null,
  modelBudget: {
    dailyUsed: 0,
    monthlyUsed: 0,
    byOperation: {
      generation: { dailyUsed: 0, monthlyUsed: 0 },
      review: { dailyUsed: 0, monthlyUsed: 0 },
    },
  },
  categories: [],
};
function mount(section = 'library', extraSearch = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/admin/words/drawguess', element: <UnifiedLibrary game="drawguess" /> },
      { path: '/admin/agents/:game', element: <SubmissionAgentsPage /> },
    ],
    {
      initialEntries: [
        section === 'agents'
          ? '/admin/agents/drawguess'
          : `/admin/words/drawguess${extraSearch === '' ? '' : `?${extraSearch.replace(/^&/, '')}`}`,
      ],
    },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router, user: userEvent.setup() };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchGameWordsStats).mockResolvedValue(stats);
  vi.mocked(fetchLibraryItems).mockImplementation(async (_game, params) => {
    const all = {
      game: 'drawguess' as const,
      items: libraryItems,
      totals: { submissions: {} },
      nextCursor: null,
    };
    if (params?.status === undefined) return all;
    return { ...all, items: libraryItems.filter((entry) => entry.status === params.status) };
  });
  vi.mocked(wordSubmissionsApi.batch).mockResolvedValue(batch);
  vi.mocked(wordSubmissionsApi.settings).mockResolvedValue(settings);
  vi.mocked(wordSubmissionsApi.agents).mockResolvedValue({ agents: [] });
  vi.mocked(wordSubmissionsApi.audit).mockResolvedValue({ events: [], statuses: [] });
});

it('ignores a stale batch parameter and shows the library stream', async () => {
  const { router } = mount('library', `batch=${batch.id}&search=lotus`);
  await screen.findByText('词语0');
  expect(screen.queryByRole('dialog', { name: '投稿批次审核' })).not.toBeInTheDocument();
  expect(screen.queryByText('投稿批次')).not.toBeInTheDocument();
  expect(router.state.location.search).toContain('search=lotus');
});

it('opens item details from a keyboard-activated card title without treating its checkbox as an action', async () => {
  const { user } = mount();
  await user.click(await screen.findByRole('checkbox', { name: '选择词语0' }));
  expect(screen.queryByRole('dialog', { name: '词条详情' })).not.toBeInTheDocument();
  const title = screen.getByRole('button', { name: '查看词语0审核详情' });
  title.focus();
  await user.keyboard('{Enter}');

  expect(await screen.findByRole('dialog', { name: '词条详情' })).toBeVisible();
});

it('opens agent details from any non-control part of the row', async () => {
  vi.mocked(wordSubmissionsApi.agents).mockResolvedValue({ agents: [authorization] });
  const { user } = mount('agents');
  const row = await screen.findByRole('row', { name: '查看 Muse 授权详情' });

  await user.click(row);

  expect(await screen.findByRole('dialog', { name: 'Muse' })).toBeVisible();
});

it.each([false, true])(
  'edits authorization parameters without issuing another credential (renew=%s)',
  async (renew) => {
    vi.mocked(wordSubmissionsApi.agents).mockResolvedValue({ agents: [authorization] });
    vi.mocked(wordSubmissionsApi.updateAgent).mockResolvedValue(authorization);
    const { user } = mount('agents');
    await user.click(await screen.findByRole('button', { name: '查看 Muse 授权' }));
    const details = await screen.findByRole('dialog', { name: 'Muse' });
    await user.click(within(details).getByRole('button', { name: '修改授权参数' }));
    const editor = await screen.findByRole('dialog', { name: '修改 Agent 授权' });
    const fields = within(editor);
    expect(fields.getByRole('textbox', { name: '名称' })).toHaveValue('Muse');
    expect(fields.getByRole('radio', { name: '保持到期时间' })).toBeChecked();
    await user.clear(fields.getByRole('textbox', { name: '名称' }));
    await user.type(fields.getByRole('textbox', { name: '名称' }), 'Muse edited');
    await user.clear(fields.getByRole('textbox', { name: '用途说明' }));
    await user.type(fields.getByRole('textbox', { name: '用途说明' }), '新用途');
    await user.click(fields.getByRole('checkbox', { name: '瞎掰王' }));
    await user.clear(fields.getByRole('spinbutton', { name: '每日投稿上限' }));
    await user.type(fields.getByRole('spinbutton', { name: '每日投稿上限' }), '50');
    await user.clear(fields.getByRole('spinbutton', { name: '未处理候选上限' }));
    await user.type(fields.getByRole('spinbutton', { name: '未处理候选上限' }), '80');
    if (renew) await user.click(fields.getByRole('radio', { name: '90 天' }));
    await user.click(fields.getByRole('button', { name: '保存授权参数' }));
    await waitFor(() =>
      expect(wordSubmissionsApi.updateAgent).toHaveBeenCalledWith(authorization.id, {
        name: 'Muse edited',
        description: '新用途',
        games: ['drawguess', 'fibking'],
        dailyQuota: 50,
        pendingQuota: 80,
        ...(renew ? { expiresInDays: 90 } : {}),
      }),
    );
    expect(wordSubmissionsApi.createAgent).not.toHaveBeenCalled();
    expect(wordSubmissionsApi.rotate).not.toHaveBeenCalled();
  },
);

it('confirms deletion of revoked authorizations and removes them from the refreshed list', async () => {
  vi.mocked(wordSubmissionsApi.agents)
    .mockResolvedValueOnce({ agents: [{ ...authorization, status: 'revoked' }] })
    .mockResolvedValue({ agents: [] });
  vi.mocked(wordSubmissionsApi.deleteAgent).mockResolvedValue({ success: true });
  const { user } = mount('agents');
  await user.click(await screen.findByRole('button', { name: '查看 Muse 授权' }));
  const details = await screen.findByRole('dialog', { name: 'Muse' });
  expect(within(details).queryByRole('button', { name: '修改授权参数' })).not.toBeInTheDocument();
  await user.click(within(details).getByRole('button', { name: '删除授权…' }));
  expect(wordSubmissionsApi.deleteAgent).not.toHaveBeenCalled();
  const confirmation = vi.mocked(showAlert).mock.calls.at(-1)?.[2]?.confirm;
  if (confirmation?.label !== '删除') throw new Error('Expected delete confirmation');
  act(() => confirmation.onPress());
  await waitFor(() =>
    expect(wordSubmissionsApi.deleteAgent).toHaveBeenCalledWith(authorization.id),
  );
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: '查看 Muse 授权' })).not.toBeInTheDocument(),
  );
});

it('selects only unlocked visible candidates, maintains indeterminate state, and clears on filtering', async () => {
  const { user } = mount();
  const all = await screen.findByRole('checkbox', { name: '全选本页' });
  await user.click(screen.getByRole('checkbox', { name: '选择词语0' }));
  expect(all).toBePartiallyChecked();
  await user.click(all);
  // Every row but the one under model review can at least move to another category.
  expect(screen.getByText('已选 9')).toBeInTheDocument();
  expect(screen.getByText('当前可选 9')).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: '选择词语4' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '移到分类… 9' })).toBeEnabled();
  expect(screen.getByRole('button', { name: '确认发布 1' })).toBeEnabled();
  expect(screen.getByRole('button', { name: '启动独立审核 2' })).toBeEnabled();
  expect(screen.getByRole('button', { name: '批量批准 3' })).toBeEnabled();
  expect(screen.getByRole('button', { name: '人工通过 3' })).toBeEnabled();
  expect(screen.getByRole('button', { name: '批量拒绝 5' })).toBeEnabled();
  await user.click(screen.getByRole('button', { name: '状态：全部状态' }));
  const filters = await screen.findByRole('dialog', { name: '选择状态' });
  await user.click(within(filters).getByRole('button', { name: '待确认发布（0）' }));
  // Filtering remounts the card stream, so the select-all checkbox is a new
  // node and must be re-queried; the selection is cleared with it.
  const allAfterFilter = await screen.findByRole('checkbox', { name: '全选本页' });
  expect(allAfterFilter).not.toBeChecked();
  expect(screen.getByText('已选 0')).toBeInTheDocument();
  expect(screen.getByText('当前可选 1')).toBeInTheDocument();
  await user.click(allAfterFilter);
  expect(screen.getByText('已选 1')).toBeInTheDocument();
  expect(screen.getByText('当前可选 1')).toBeInTheDocument();
});

it('starts approved/failed items from the bulk bar and never includes locked items', async () => {
  const { user } = mount();
  await user.click(await screen.findByRole('checkbox', { name: '选择词语3' }));
  await user.click(await screen.findByRole('checkbox', { name: '选择词语9' }));
  await user.click(screen.getByRole('button', { name: '启动独立审核 2' }));
  const dialog = await screen.findByRole('dialog', { name: '启动独立审核' });
  expect(within(dialog).getByText('词语3')).toBeInTheDocument();
  expect(within(dialog).getByText('词语9')).toBeInTheDocument();
  expect(within(dialog).queryByText('词语0')).not.toBeInTheDocument();
  expect(within(dialog).queryByText('词语1')).not.toBeInTheDocument();
  expect(wordSubmissionsApi.action).not.toHaveBeenCalled();
});

it('reviews without a reason and freezes retries', async () => {
  vi.mocked(wordSubmissionsApi.settings).mockResolvedValue({
    ...settings,
    modelBudget: {
      dailyUsed: 93,
      monthlyUsed: 696,
      byOperation: {
        generation: { dailyUsed: 93, monthlyUsed: 696 },
        review: { dailyUsed: 0, monthlyUsed: 0 },
      },
    },
  });
  vi.mocked(wordSubmissionsApi.action)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ id: crypto.randomUUID(), status: 'queued' });
  const { user } = mount();
  await user.click(await screen.findByRole('checkbox', { name: '选择词语3' }));
  await user.click(await screen.findByRole('checkbox', { name: '选择词语9' }));
  const review = await screen.findByRole('button', { name: '启动独立审核 2' });
  expect(review).toBeEnabled();
  expect(screen.queryByRole('button', { name: /强制审核/ })).not.toBeInTheDocument();
  await user.click(review);
  const dialog = await screen.findByRole('dialog', { name: '启动独立审核' });
  expect(within(dialog).getByText(/可能产生费用/)).toBeInTheDocument();
  expect(wordSubmissionsApi.action).not.toHaveBeenCalled();
  expect(within(dialog).queryByRole('textbox', { name: '操作原因' })).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: '启动独立审核 (2)' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('offline');
  await user.click(within(dialog).getByRole('button', { name: '重试同一请求' }));
  await waitFor(() => expect(wordSubmissionsApi.action).toHaveBeenCalledTimes(2));
  const calls = vi.mocked(wordSubmissionsApi.action).mock.calls;
  expect(calls[0]).toEqual(calls[1]);
  expect(calls[0]?.[1]).toMatchObject({
    action: 'review',
    reason: '',
    items: [{ id: batch.items[3]?.id }, { id: batch.items[9]?.id }],
  });
});

it('offers selected and single-item review without separate force controls', async () => {
  const { user } = mount();
  await user.click(await screen.findByRole('checkbox', { name: '全选本页' }));
  await user.click(screen.getByRole('button', { name: '启动独立审核 2' }));
  let dialog = await screen.findByRole('dialog', { name: '启动独立审核' });
  expect(within(dialog).queryByText('词语1')).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: '取消' }));
  await user.click(screen.getByRole('button', { name: '查看词语2审核详情' }));
  const drawer = await screen.findByRole('dialog', { name: '词条详情' });
  await user.click(within(drawer).getByRole('button', { name: '重新审核…' }));
  dialog = await screen.findByRole('dialog', { name: '启动独立审核' });
  expect(within(dialog).getByText('词语2')).toBeInTheDocument();
  expect(wordSubmissionsApi.action).not.toHaveBeenCalled();
});

it('does not depend on the budget request for administrator review', async () => {
  vi.mocked(wordSubmissionsApi.settings).mockRejectedValue(new Error('settings offline'));
  const { user } = mount();
  await user.click(await screen.findByRole('checkbox', { name: '选择词语3' }));
  await user.click(await screen.findByRole('checkbox', { name: '选择词语9' }));
  expect(await screen.findByRole('button', { name: '启动独立审核 2' })).toBeEnabled();
  expect(wordSubmissionsApi.settings).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: /强制审核/ })).not.toBeInTheDocument();
});

it('bulk publishes only passed items and retries the same immutable action after network uncertainty', async () => {
  vi.mocked(wordSubmissionsApi.action)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ id: crypto.randomUUID(), status: 'complete' });
  const { user } = mount();
  await user.click(await screen.findByRole('checkbox', { name: '全选本页' }));
  await user.click(screen.getByRole('button', { name: '确认发布 1' }));
  const dialog = await screen.findByRole('dialog', { name: '确认发布' });
  await user.click(within(dialog).getByRole('button', { name: '确认发布 (1)' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('offline');
  await user.click(within(dialog).getByRole('button', { name: '重试同一请求' }));
  await waitFor(() => expect(wordSubmissionsApi.action).toHaveBeenCalledTimes(2));
  const calls = vi.mocked(wordSubmissionsApi.action).mock.calls;
  expect(calls[0]).toEqual(calls[1]);
  expect(calls[0]?.[1]).toMatchObject({
    action: 'publish',
    items: [{ id: batch.items[1]?.id, revision: 1 }],
  });
  expect(calls[0]?.[1].items).toHaveLength(1);
});

it('bulk approves pending, failed and rejected items without a reason, but does not publish', async () => {
  vi.mocked(wordSubmissionsApi.action)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ id: crypto.randomUUID(), status: 'complete' });
  const { user } = mount();
  await user.click(await screen.findByRole('checkbox', { name: '全选本页' }));
  await user.click(screen.getByRole('button', { name: '人工通过 3' }));
  const dialog = await screen.findByRole('dialog', { name: '人工通过' });
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
  expect(within(dialog).getByText(/通过后仍须单独确认发布/)).toBeInTheDocument();
  expect(within(dialog).queryByText('词语1')).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: '人工通过 (3)' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('offline');
  await user.click(within(dialog).getByRole('button', { name: '重试同一请求' }));
  await waitFor(() => expect(wordSubmissionsApi.action).toHaveBeenCalledTimes(2));
  const calls = vi.mocked(wordSubmissionsApi.action).mock.calls;
  expect(calls[0]).toEqual(calls[1]);
  expect(calls[0]?.[1]).toMatchObject({
    action: 'approve',
    reason: '',
    items: [
      { id: batch.items[0]?.id, revision: 1 },
      { id: batch.items[2]?.id, revision: 1 },
      { id: batch.items[3]?.id, revision: 1 },
    ],
  });
});

it('bulk endorses pending, failed and rejected items for review without calling the model', async () => {
  vi.mocked(wordSubmissionsApi.action).mockResolvedValueOnce({
    id: crypto.randomUUID(),
    status: 'complete',
  });
  const { user } = mount();
  await user.click(await screen.findByRole('checkbox', { name: '全选本页' }));
  await user.click(screen.getByRole('button', { name: '批量批准 3' }));
  const dialog = await screen.findByRole('dialog', { name: '批准进入审核' });
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
  expect(within(dialog).getByText(/只表示你看过并同意送审/)).toBeInTheDocument();
  expect(within(dialog).getByText('词语0')).toBeInTheDocument();
  // The bulk bar shares the drawer's endorsement eligibility
  // (pending/failed/rejected), so failed and rejected items are endorsed
  // in bulk too.
  expect(within(dialog).getByText('词语2')).toBeInTheDocument();
  expect(within(dialog).getByText('词语3')).toBeInTheDocument();
  expect(within(dialog).queryByText('词语1')).not.toBeInTheDocument();
  expect(within(dialog).queryByText('词语9')).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: '批准进入审核 (3)' }));
  await waitFor(() => expect(wordSubmissionsApi.action).toHaveBeenCalledTimes(1));
  const calls = vi.mocked(wordSubmissionsApi.action).mock.calls;
  expect(calls[0]?.[0]).toBe(batch.id);
  expect(calls[0]?.[1]).toMatchObject({
    action: 'endorse',
    reason: '',
    items: [
      { id: batch.items[0]?.id, revision: 1 },
      { id: batch.items[2]?.id, revision: 1 },
      { id: batch.items[3]?.id, revision: 1 },
    ],
  });
});

it('bulk dismisses pending, passed, failed and rejected items with the drawer eligibility', async () => {
  vi.mocked(wordSubmissionsApi.action).mockResolvedValueOnce({
    id: crypto.randomUUID(),
    status: 'complete',
  });
  const { user } = mount();
  await user.click(await screen.findByRole('checkbox', { name: '全选本页' }));
  await user.click(screen.getByRole('button', { name: '批量拒绝 5' }));
  const dialog = await screen.findByRole('alertdialog', { name: '拒绝候选' });
  // The reason stays optional; the dialog still offers it for dismissals.
  expect(within(dialog).getByRole('textbox', { name: '操作原因' })).toBeInTheDocument();
  // The bulk bar shares the drawer's dismissal eligibility
  // (pending/approved/passed/failed/rejected), so passed, failed and
  // rejected items are dismissed in bulk too.
  expect(within(dialog).getByText('词语0')).toBeInTheDocument();
  expect(within(dialog).getByText('词语1')).toBeInTheDocument();
  expect(within(dialog).getByText('词语2')).toBeInTheDocument();
  expect(within(dialog).getByText('词语3')).toBeInTheDocument();
  expect(within(dialog).getByText('词语9')).toBeInTheDocument();
  expect(within(dialog).queryByText('词语4')).not.toBeInTheDocument();
  expect(within(dialog).queryByText('词语5')).not.toBeInTheDocument();
  expect(within(dialog).queryByText('词语6')).not.toBeInTheDocument();
  expect(within(dialog).queryByText('词语7')).not.toBeInTheDocument();
  expect(within(dialog).queryByText('词语8')).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: '拒绝候选 (5)' }));
  await waitFor(() => expect(wordSubmissionsApi.action).toHaveBeenCalledTimes(1));
  const calls = vi.mocked(wordSubmissionsApi.action).mock.calls;
  expect(calls[0]?.[0]).toBe(batch.id);
  expect(calls[0]?.[1]).toMatchObject({
    action: 'dismiss',
    reason: '',
    items: [
      { id: batch.items[0]?.id, revision: 1 },
      { id: batch.items[1]?.id, revision: 1 },
      { id: batch.items[2]?.id, revision: 1 },
      { id: batch.items[3]?.id, revision: 1 },
      { id: batch.items[9]?.id, revision: 1 },
    ],
  });
});

it('offers single-item endorsement for pending without a review button', async () => {
  const { user } = mount();
  await user.click(await screen.findByRole('button', { name: '查看词语0审核详情' }));
  const drawer = await screen.findByRole('dialog', { name: '词条详情' });
  expect(within(drawer).queryByRole('button', { name: '启动审核…' })).not.toBeInTheDocument();
  await user.click(within(drawer).getByRole('button', { name: '批准进入审核…' }));
  const dialog = await screen.findByRole('dialog', { name: '批准进入审核' });
  await user.click(within(dialog).getByRole('button', { name: '批准进入审核 (1)' }));
  await waitFor(() =>
    expect(wordSubmissionsApi.action).toHaveBeenCalledWith(
      batch.id,
      expect.objectContaining({
        action: 'endorse',
        items: [expect.objectContaining({ id: batch.items[0]?.id })],
      }),
    ),
  );
});

it('bulk withdraws approval for approved items without calling the model', async () => {
  vi.mocked(wordSubmissionsApi.action).mockResolvedValueOnce({
    id: crypto.randomUUID(),
    status: 'complete',
  });
  const { user } = mount();
  await user.click(await screen.findByRole('checkbox', { name: '全选本页' }));
  await user.click(screen.getByRole('button', { name: '批量撤回批准 1' }));
  const dialog = await screen.findByRole('dialog', { name: '撤回批准' });
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
  expect(within(dialog).getByText(/只把已批准的词条退回待批准队列/)).toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: '撤回批准 (1)' }));
  await waitFor(() => expect(wordSubmissionsApi.action).toHaveBeenCalledTimes(1));
  const calls = vi.mocked(wordSubmissionsApi.action).mock.calls;
  expect(calls[0]?.[0]).toBe(batch.id);
  expect(calls[0]?.[1]).toMatchObject({
    action: 'unendorse',
    reason: '',
    items: [{ id: batch.items[9]?.id, revision: 1 }],
  });
});

it('offers single-item unendorsement for approved without an endorsement button', async () => {
  const { user } = mount();
  await user.click(await screen.findByRole('button', { name: '查看词语9审核详情' }));
  const drawer = await screen.findByRole('dialog', { name: '词条详情' });
  expect(within(drawer).queryByRole('button', { name: '批准进入审核…' })).not.toBeInTheDocument();
  await user.click(within(drawer).getByRole('button', { name: '撤回批准…' }));
  const dialog = await screen.findByRole('dialog', { name: '撤回批准' });
  await user.click(within(dialog).getByRole('button', { name: '撤回批准 (1)' }));
  await waitFor(() =>
    expect(wordSubmissionsApi.action).toHaveBeenCalledWith(
      batch.id,
      expect.objectContaining({
        action: 'unendorse',
        items: [expect.objectContaining({ id: batch.items[9]?.id })],
      }),
    ),
  );
});

it('keeps contextual actions in the drawer and preserves the original verdict after human approval', async () => {
  vi.mocked(wordSubmissionsApi.batch).mockResolvedValue({
    ...batch,
    items: [
      {
        ...candidate('passed', 2),
        review: candidate('rejected', 2).review,
        approvalReason: '人工已核对',
      },
    ],
  });
  const { user } = mount();
  await user.click(await screen.findByRole('button', { name: '查看词语2审核详情' }));
  const drawer = await screen.findByRole('dialog', { name: '词条详情' });
  expect(within(drawer).getByText(/原模型结论：未通过/)).toBeInTheDocument();
  expect(within(drawer).getByText(/人工通过说明：人工已核对/)).toBeInTheDocument();
  const publish = within(drawer).getByRole('button', { name: '确认发布…' });
  // The record's actions sit in the panel's fixed footer, never in the scrolling body.
  expect(publish.closest('footer')).toHaveClass('panel-dialog-footer');
  await user.click(publish);
  expect(await screen.findByRole('dialog', { name: '确认发布' })).toBeInTheDocument();
});

it('shows a reason-free human decision separately from the preserved failed review', async () => {
  vi.mocked(wordSubmissionsApi.batch).mockResolvedValue({
    ...batch,
    items: [
      {
        ...candidate('passed', 3),
        review: null,
        failure: 'model-review:invalidOutput',
        approvalReason: '',
      },
    ],
  });
  const { user } = mount();
  await user.click(await screen.findByRole('button', { name: '查看词语3审核详情' }));
  const drawer = await screen.findByRole('dialog', { name: '词条详情' });
  expect(within(drawer).getByText(/已人工通过；未修改原模型结论/)).toBeInTheDocument();
  expect(within(drawer).getByRole('alert')).toHaveTextContent('独立审核未完成；已记录人工通过');
  expect(within(drawer).getByText('诊断码：model-review:invalidOutput')).toBeInTheDocument();
  expect(within(drawer).getByRole('button', { name: '确认发布…' })).toBeEnabled();
  expect(within(drawer).queryByRole('button', { name: '人工通过…' })).not.toBeInTheDocument();
});

it.each(['pending', 'failed', 'rejected'] as const)(
  'offers single-item human approval for %s without depending on evidence',
  async (status) => {
    const review = candidate('rejected', 3).review;
    if (review === null) throw new Error('Expected model rejection fixture');
    vi.mocked(wordSubmissionsApi.batch).mockResolvedValue({
      ...batch,
      items: [
        {
          ...candidate(status, 3),
          review: status === 'rejected' ? { ...review, canOverride: false } : null,
          failure: status === 'failed' ? 'model-review:configuration' : null,
        },
      ],
    });
    const { user } = mount();
    await user.click(await screen.findByRole('button', { name: '查看词语3审核详情' }));
    const drawer = await screen.findByRole('dialog', { name: '词条详情' });
    if (status === 'failed') {
      expect(within(drawer).getByRole('alert')).toHaveTextContent('不代表词条不合格');
      expect(within(drawer).getByText('诊断码：model-review:configuration')).toBeInTheDocument();
    }
    expect(within(drawer).queryByRole('button', { name: '确认发布…' })).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: '人工通过…' }));
    const dialog = await screen.findByRole('dialog', { name: '人工通过' });
    await user.click(within(dialog).getByRole('button', { name: '人工通过 (1)' }));
    await waitFor(() =>
      expect(wordSubmissionsApi.action).toHaveBeenCalledWith(
        batch.id,
        expect.objectContaining({
          action: 'approve',
          reason: '',
          items: [expect.objectContaining({ id: candidate(status, 3).id })],
        }),
      ),
    );
  },
);

it('recomputes credential expiry when the authorization list is refreshed', async () => {
  const initialTime = Date.parse('2026-11-13T00:00:00.000Z');
  const clock = vi.spyOn(Date, 'now').mockReturnValue(initialTime);
  try {
    vi.mocked(wordSubmissionsApi.agents).mockResolvedValue({
      agents: [
        {
          id: batch.agentId,
          name: 'Muse',
          description: '',
          games: ['drawguess'],
          status: 'active',
          dailyQuota: 100,
          pendingQuota: 200,
          pending: 0,
          submittedToday: 0,
          createdAt: batch.createdAt,
          credential: {
            id: '30000000-0000-4000-8000-000000000001',
            prefix: 'wst_test',
            expiresAt: '2026-11-13T00:00:01.000Z',
            revokedAt: null,
          },
        },
      ],
    });
    const { client } = mount('agents');
    expect(await screen.findByText('有效', { exact: true })).toBeInTheDocument();
    clock.mockReturnValue(initialTime + 2000);
    await act(() => client.refetchQueries({ queryKey: ['admin', 'word-submissions'] }));
    expect(await screen.findByText('已过期', { exact: true })).toBeInTheDocument();
  } finally {
    clock.mockRestore();
  }
});

it('shows issuance secrets only in local dialog state and reports copy failure without caching the token', async () => {
  const issued = {
    agent: {
      id: batch.agentId,
      name: 'Muse',
      description: '',
      games: ['drawguess'] as const,
      status: 'active' as const,
      dailyQuota: 100,
      pendingQuota: 200,
      pending: 0,
      submittedToday: 0,
      createdAt: batch.createdAt,
      credential: null,
    },
    token: 'wst_' + 'b'.repeat(64),
  };
  vi.mocked(wordSubmissionsApi.createAgent).mockResolvedValue({
    ...issued,
    agent: { ...issued.agent, games: [...issued.agent.games] },
  });
  const { user, client } = mount('agents');
  await user.click(await screen.findByRole('button', { name: '新建授权' }));
  const form = await screen.findByRole('dialog', { name: '新建 Agent 授权' });
  await user.type(within(form).getByRole('textbox', { name: '名称' }), 'Muse');
  await user.click(within(form).getByRole('button', { name: '创建并显示凭证' }));
  const secret = await screen.findByRole('alertdialog', { name: '请立即保存完整凭证' });
  expect(within(secret).getByRole('textbox', { name: '完整投稿凭证' })).toHaveValue(issued.token);
  // The secret is shown once: no dismiss control, and Escape leaves it open until it is saved.
  expect(within(secret).queryByRole('button', { name: /^关闭/ })).toBeNull();
  await user.keyboard('{Escape}');
  expect(secret).toBeInTheDocument();
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('clipboard denied'));
  await user.click(within(secret).getByRole('button', { name: '复制凭证' }));
  expect(await within(secret).findByRole('status')).toHaveTextContent('复制失败');
  expect(handleError).toHaveBeenCalled();
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map((entry) => entry.state),
    ),
  ).not.toContain(issued.token);
  expect(
    JSON.stringify(
      client
        .getMutationCache()
        .getAll()
        .map((entry) => entry.state),
    ),
  ).not.toContain(issued.token);
  await user.click(within(secret).getByRole('button', { name: '我已保存，关闭' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
