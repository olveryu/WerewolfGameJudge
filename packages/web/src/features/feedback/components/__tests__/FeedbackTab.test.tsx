/**
 * Feedback UI preserves operation identity and exposes uncertain delivery recovery; a draft being
 * written keeps the announcement panel from closing without asking.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AlertHost } from '@/components/AlertHost';
import { PanelDialog } from '@/components/PanelDialog';
import * as feedbackApi from '@/features/feedback/services/feedbackApi';
import { TESTIDS } from '@/testids';

import { FeedbackTab } from '../FeedbackTab';

vi.mock('@/features/feedback/services/feedbackApi');
vi.mock('@/utils/errorPipeline', () => ({ handleError: vi.fn() }));
vi.mock('@/components/AppToaster', () => ({ toast: { success: vi.fn(), info: vi.fn() } }));

function createDeferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

/** The tab as the announcement panel renders it. */
function renderFeedbackTab(onClose: () => void = vi.fn()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <PanelDialog
        open
        title="公告与反馈"
        height="expandable"
        unsavedChanges={null}
        onClose={onClose}
        footer={null}
      >
        <FeedbackTab userId="user-1" onUnreadChange={vi.fn()} />
      </PanelDialog>
      <AlertHost />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
});

it('shows a load failure with retry instead of an empty history', async () => {
  const user = userEvent.setup();
  const getHistory = vi
    .mocked(feedbackApi.getFeedbackHistory)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce([]);
  renderFeedbackTab();

  expect(await screen.findByRole('alert')).toHaveTextContent('反馈记录加载失败');
  expect(screen.queryByText('没有进行中的反馈')).toBeNull();
  await user.click(screen.getByRole('button', { name: '重试' }));

  expect(await screen.findByText('没有进行中的反馈')).toBeInTheDocument();
  expect(getHistory).toHaveBeenCalledTimes(2);
});

it('reuses the operation after a lost response, shows uncertainty, and reconciles the stored record', async () => {
  const user = userEvent.setup();
  const getHistory = vi.mocked(feedbackApi.getFeedbackHistory).mockResolvedValue([]);
  const submit = vi
    .mocked(feedbackApi.submitFeedback)
    .mockRejectedValueOnce(new Error('response lost'))
    .mockResolvedValueOnce({ feedbackId: 'stored-id', syncStatus: 'uncertain' });
  const item: feedbackApi.FeedbackItem = {
    id: 'stored-id',
    content: '反馈内容',
    appVersion: '1.0',
    githubIssueNumber: null,
    status: 'open',
    syncStatus: 'uncertain',
    createdAt: '2026-09-17T00:00:00.000Z',
    replies: [],
  };
  renderFeedbackTab();

  await user.click(await screen.findByTestId(TESTIDS.feedbackNewButton));
  await user.type(screen.getByTestId(TESTIDS.feedbackInput), '反馈内容');
  await user.click(screen.getByTestId(TESTIDS.feedbackSubmitButton));
  expect(screen.getByTestId(TESTIDS.feedbackSubmitButton)).toBeEnabled();
  getHistory.mockResolvedValue([item]);
  await user.click(screen.getByTestId(TESTIDS.feedbackSubmitButton));
  expect(await screen.findByText('待同步')).toBeInTheDocument();
  expect(submit).toHaveBeenCalledTimes(2);
  expect(submit.mock.calls[0]?.[2]).toEqual(submit.mock.calls[1]?.[2]);
  expect(submit.mock.calls[0]?.[2]).toEqual(expect.any(String));

  await user.click(screen.getByTestId(TESTIDS.feedbackHistoryItem(item.id)));
  expect(screen.getByText('远端结果待核对')).toBeInTheDocument();
  expect(screen.getByTestId(TESTIDS.feedbackResolveButton)).toBeDisabled();

  const synchronization =
    createDeferred<Awaited<ReturnType<typeof feedbackApi.syncFeedbackDelivery>>>();
  const refreshedHistory = createDeferred<feedbackApi.FeedbackItem[]>();
  vi.mocked(feedbackApi.syncFeedbackDelivery).mockReturnValueOnce(synchronization.promise);
  getHistory.mockReturnValueOnce(refreshedHistory.promise);
  const syncButton = screen.getByRole('button', { name: '核对反馈同步状态' });
  expect(syncButton).toBeEnabled();
  await user.click(syncButton);
  expect(feedbackApi.syncFeedbackDelivery).toHaveBeenCalledWith(item.id);
  expect(getHistory).toHaveBeenCalledTimes(2);
  // Busy, not disabled: the key keeps focus while its own check runs and swallows a second press.
  const busySyncButton = screen.getByRole('button', { name: '核对反馈同步状态' });
  expect(busySyncButton).toBeEnabled();
  expect(busySyncButton).toHaveAttribute('aria-disabled', 'true');
  expect(busySyncButton).toHaveAttribute('aria-busy', 'true');
  expect(busySyncButton).toHaveFocus();
  await user.click(busySyncButton);
  expect(feedbackApi.syncFeedbackDelivery).toHaveBeenCalledTimes(1);

  await act(async () => {
    synchronization.resolve({ success: true, syncStatus: 'synced' });
    await synchronization.promise;
  });
  expect(getHistory).toHaveBeenCalledTimes(3);
  expect(screen.getByText('远端结果待核对')).toBeInTheDocument();

  await act(async () => {
    refreshedHistory.resolve([{ ...item, syncStatus: 'synced', githubIssueNumber: 42 }]);
    await refreshedHistory.promise;
  });
  expect(screen.queryByText('远端结果待核对')).toBeNull();
  expect(screen.getByTestId(TESTIDS.feedbackResolveButton)).toBeEnabled();
  expect(submit).toHaveBeenCalledTimes(2);
});

it('keeps the submit key focused and busy, not disabled, while its own submission runs', async () => {
  const user = userEvent.setup();
  vi.mocked(feedbackApi.getFeedbackHistory).mockResolvedValue([]);
  const submission = createDeferred<Awaited<ReturnType<typeof feedbackApi.submitFeedback>>>();
  const submit = vi.mocked(feedbackApi.submitFeedback).mockReturnValueOnce(submission.promise);
  renderFeedbackTab();

  await user.click(await screen.findByTestId(TESTIDS.feedbackNewButton));
  await user.type(screen.getByTestId(TESTIDS.feedbackInput), '反馈内容');
  await user.click(screen.getByTestId(TESTIDS.feedbackSubmitButton));

  const submitKey = screen.getByTestId(TESTIDS.feedbackSubmitButton);
  expect(submitKey).toBeEnabled();
  expect(submitKey).toHaveAttribute('aria-disabled', 'true');
  expect(submitKey).toHaveAttribute('aria-busy', 'true');
  // In flight it keeps its own name; its spinner is hidden, the key states the wait itself.
  expect(submitKey).toHaveAccessibleName('提交反馈');
  expect(submitKey.querySelector('progress.spinner')).toHaveAttribute('aria-hidden', 'true');
  expect(within(submitKey).queryByRole('progressbar')).toBeNull();
  expect(submitKey).toHaveFocus();
  await user.click(submitKey);
  expect(submit).toHaveBeenCalledTimes(1);
  // The send holds the panel it was typed in: its close key waits with it.
  await waitFor(() => expect(screen.getByRole('button', { name: '关闭详情' })).toBeDisabled());

  await act(async () => {
    submission.resolve({ feedbackId: 'stored-id', syncStatus: 'synced' });
    await submission.promise;
  });
  await waitFor(() => expect(screen.getByRole('button', { name: '关闭详情' })).toBeEnabled());
});

it('marks only the checking row busy while a sync runs, not the reply key', async () => {
  const user = userEvent.setup();
  const item: feedbackApi.FeedbackItem = {
    id: 'stored-id',
    content: '反馈内容',
    appVersion: '1.0',
    githubIssueNumber: 42,
    status: 'open',
    syncStatus: 'synced',
    createdAt: '2026-09-17T00:00:00.000Z',
    replies: [
      {
        id: 'reply-id',
        body: '追问内容',
        isAdmin: 0,
        isRead: 1,
        syncStatus: 'uncertain',
        createdAt: '2026-09-17T01:00:00.000Z',
      },
    ],
  };
  vi.mocked(feedbackApi.getFeedbackHistory).mockResolvedValue([item]);
  const synchronization =
    createDeferred<Awaited<ReturnType<typeof feedbackApi.syncFeedbackDelivery>>>();
  vi.mocked(feedbackApi.syncFeedbackDelivery).mockReturnValueOnce(synchronization.promise);
  renderFeedbackTab();

  await user.click(await screen.findByTestId(TESTIDS.feedbackHistoryItem(item.id)));
  await user.click(screen.getByRole('button', { name: '核对反馈同步状态' }));
  expect(feedbackApi.syncFeedbackDelivery).toHaveBeenCalledWith('reply-id');

  expect(screen.getByRole('button', { name: '核对反馈同步状态' })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  const replyKey = screen.getByTestId(TESTIDS.feedbackReplySendButton);
  expect(replyKey).toBeDisabled();
  expect(replyKey).not.toHaveAttribute('aria-busy', 'true');
  expect(replyKey.querySelector('progress.spinner')).toBeNull();
  // A delivery check is not a save of the user's input: the panel stays closable.
  expect(screen.getByRole('button', { name: '关闭详情' })).toBeEnabled();

  // The submit key, reachable during the check, waits on it without claiming to submit.
  await user.click(screen.getByTestId(TESTIDS.feedbackBackButton));
  await user.click(screen.getByTestId(TESTIDS.feedbackNewButton));
  const submitKey = screen.getByTestId(TESTIDS.feedbackSubmitButton);
  expect(submitKey).toBeDisabled();
  expect(submitKey).not.toHaveAttribute('aria-busy', 'true');
  expect(submitKey.querySelector('progress.spinner')).toBeNull();

  await act(async () => {
    synchronization.resolve({ success: true, syncStatus: 'synced' });
    await synchronization.promise;
  });
});

it('takes one status change per press: the resolve keys hold while the request runs', async () => {
  const user = userEvent.setup();
  const item: feedbackApi.FeedbackItem = {
    id: 'fb-1',
    content: '反馈内容',
    appVersion: '1.0',
    githubIssueNumber: null,
    status: 'open',
    syncStatus: 'synced',
    createdAt: '2026-09-17T00:00:00.000Z',
    replies: [
      {
        id: 'r-1',
        body: '已修复',
        isAdmin: 1,
        isRead: 1,
        syncStatus: 'synced',
        createdAt: '2026-09-18T00:00:00.000Z',
      },
    ],
  };
  vi.mocked(feedbackApi.getFeedbackHistory).mockResolvedValue([item]);
  const resolved = createDeferred<void>();
  const resolve = vi.mocked(feedbackApi.resolveFeedback).mockReturnValue(resolved.promise);
  renderFeedbackTab();

  expect(await screen.findByText('已回复')).toBeInTheDocument();
  await user.click(await screen.findByText('反馈内容'));
  expect(screen.getByText('我')).toBeInTheDocument();
  expect(screen.getByText('开发者')).toBeInTheDocument();
  const chip = screen.getByTestId(TESTIDS.feedbackResolveButton);
  expect(chip).toHaveTextContent('进行中');
  const answer = screen.getByRole('button', { name: /问题解决了/ });
  await user.click(chip);
  await user.click(chip);
  expect(chip).toHaveAttribute('aria-busy', 'true');
  expect(chip).toHaveFocus();
  expect(answer).toBeDisabled();
  await user.click(answer);

  expect(resolve).toHaveBeenCalledTimes(1);
  await act(async () => resolved.resolve());
  expect(chip).not.toHaveAttribute('aria-busy');
});

it('keeps the reply key busy and focused until the history reload after a sent reply settles', async () => {
  const user = userEvent.setup();
  const item: feedbackApi.FeedbackItem = {
    id: 'stored-id',
    content: '反馈内容',
    appVersion: '1.0',
    githubIssueNumber: 42,
    status: 'open',
    syncStatus: 'synced',
    createdAt: '2026-09-17T00:00:00.000Z',
    replies: [],
  };
  const reload = createDeferred<feedbackApi.FeedbackItem[]>();
  vi.mocked(feedbackApi.getFeedbackHistory)
    .mockResolvedValueOnce([item])
    .mockReturnValueOnce(reload.promise);
  const reply = vi
    .mocked(feedbackApi.replyToFeedback)
    .mockResolvedValue({ success: true, replyId: 'reply-new', syncStatus: 'synced' });
  renderFeedbackTab();

  await user.click(await screen.findByTestId(TESTIDS.feedbackHistoryItem(item.id)));
  await user.type(screen.getByTestId(TESTIDS.feedbackReplyInput), '追问内容');
  await user.click(screen.getByTestId(TESTIDS.feedbackReplySendButton));
  expect(reply).toHaveBeenCalledTimes(1);

  // The text has cleared and the reload is still running: the key is busy, not disabled.
  const replyKey = screen.getByTestId(TESTIDS.feedbackReplySendButton);
  expect(replyKey).toBeEnabled();
  expect(replyKey).toHaveAttribute('aria-busy', 'true');
  expect(replyKey).toHaveFocus();

  await act(async () => {
    reload.resolve([item]);
    await reload.promise;
  });
  expect(replyKey).not.toHaveAttribute('aria-busy');
  expect(replyKey).toBeDisabled();
});

it('asks before the panel closes on a feedback being written, and closes at once when empty', async () => {
  const user = userEvent.setup();
  vi.mocked(feedbackApi.getFeedbackHistory).mockResolvedValue([]);
  const onClose = vi.fn();
  renderFeedbackTab(onClose);

  await user.click(await screen.findByTestId(TESTIDS.feedbackNewButton));
  await user.type(screen.getByTestId(TESTIDS.feedbackInput), '反馈内容');
  await user.click(screen.getByRole('button', { name: '关闭详情' }));
  expect(await screen.findByText('放弃修改？')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '取消' }));
  expect(onClose).not.toHaveBeenCalled();

  await user.clear(screen.getByTestId(TESTIDS.feedbackInput));
  await user.click(screen.getByRole('button', { name: '关闭详情' }));
  expect(onClose).toHaveBeenCalledOnce();
});
