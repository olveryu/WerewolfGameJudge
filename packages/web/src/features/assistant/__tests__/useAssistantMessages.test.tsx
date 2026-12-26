import type { WerewolfView } from '@game-judge/game-engine/games/werewolf/public';
import {
  ASSISTANT_MAX_HISTORY_CONTENT_LENGTH,
  type AssistantHistoryMessage,
} from '@game-judge/game-engine/platform/assistant';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { type KeyGroup, pressSubmitKey } from '@/components/keyGroup';
import { KeyLook, type SubmitKey } from '@/components/keyPress';
import { AssistantWindow } from '@/features/assistant/components/AssistantWindow';
import {
  ASSISTANT_SAVE_DEBOUNCE_MS,
  type AssistantWindowKey,
  useAssistantMessages,
} from '@/features/assistant/hooks/useAssistantMessages';
import type { GameAssistant } from '@/features/assistant/model/GameAssistant';
import { werewolfAssistant } from '@/games/werewolf/assistant/werewolfAssistant';
import type { LinkSnapshot } from '@/platform/realtime/types';
import { storage } from '@/platform/storage/localStorage';
import {
  askAssistant,
  type AssistantAskOutcome,
  type AssistantRequestBody,
} from '@/services/assistant/assistantChatService';
import {
  readAssistantMessages,
  writeAssistantMessages,
} from '@/services/assistant/assistantMessageStore';
import {
  createFakeRoomLink,
  idleLinkSnapshot,
  readyLinkSnapshot,
  testIdentity,
} from '@/test-utils/linkSnapshot';
import { buildWerewolfTestView } from '@/test-utils/werewolfState';
import { showDestructiveAlert, showErrorToast, showNoticeToast } from '@/utils/alertPresets';

vi.mock('@/utils/alertPresets', () => ({
  showDestructiveAlert: vi.fn(),
  showErrorToast: vi.fn(),
  showNoticeToast: vi.fn(),
}));

vi.mock('@/services/assistant/assistantChatService', () => ({ askAssistant: vi.fn() }));

interface FakeState {
  readonly gameType: 'avalon';
  readonly roomCode: string;
  readonly hostUserId: string;
}

const USER = 'user-1';
const OWNER = { gameType: 'avalon', userId: USER, roomId: 'room-1', isSeated: true } as const;
const STATE: FakeState = { gameType: 'avalon', roomCode: '1234', hostUserId: 'host' };
const fakeAssistant: GameAssistant<FakeState, { readonly seat: number }> = {
  title: '测试助手',
  phaseLabel: () => '等待入座',
  isSeated: () => true,
  buildContext: () => ({ seat: 0 }),
  quickQuestions: () => [],
  shouldPulse: () => false,
};
const readySource = {
  getSnapshot: (): LinkSnapshot<FakeState> =>
    readyLinkSnapshot(
      testIdentity('avalon', { userId: USER, roomId: OWNER.roomId }),
      createRoomSnapshot(STATE, 1),
    ),
};

function answerWith(outcome: AssistantAskOutcome, deltas: readonly string[] = []) {
  vi.mocked(askAssistant).mockImplementationOnce(async (_scope, _body, _signal, onDelta) => {
    for (const delta of deltas) onDelta(delta);
    return outcome;
  });
}

/**
 * An ask that streams `deltas`, then stays open until the request is aborted; it reports the
 * cancel `settleDelayMs` after the abort (a network read can end a moment later).
 */
function answerUntilAborted(deltas: readonly string[] = [], settleDelayMs = 0) {
  vi.mocked(askAssistant).mockImplementationOnce(
    (_scope, _body, signal, onDelta) =>
      new Promise<AssistantAskOutcome>((resolve) => {
        for (const delta of deltas) onDelta(delta);
        signal.addEventListener('abort', () => {
          if (settleDelayMs === 0) resolve({ kind: 'cancelled' });
          else setTimeout(() => resolve({ kind: 'cancelled' }), settleDelayMs);
        });
      }),
  );
}

function renderReadyHook() {
  return renderHook(() => useAssistantMessages(readySource, fakeAssistant, true, OWNER, vi.fn()));
}

function sentSignal(index = 0): AbortSignal {
  const call = vi.mocked(askAssistant).mock.calls[index];
  if (call === undefined) throw new Error('No ask was sent');
  return call[2];
}

/** Confirm the「清除聊天记录」alert the last handleClearHistory opened. */
function confirmClearHistory() {
  const onConfirm = vi.mocked(showDestructiveAlert).mock.lastCall?.[3];
  if (onConfirm === undefined) throw new Error('No clear-history alert was opened');
  void onConfirm();
}

function sentBody(index = 0): AssistantRequestBody {
  const call = vi.mocked(askAssistant).mock.calls[index];
  if (call === undefined) throw new Error('No ask was sent');
  return call[1];
}

/** How window key `key` draws against the window's group now (the one look table). */
function lookOf(
  chat: { readonly keys: KeyGroup; readonly keyOf: (key: AssistantWindowKey) => SubmitKey },
  key: AssistantWindowKey,
): KeyLook {
  return chat.keys.lookOf(chat.keyOf(key).key);
}

describe('useAssistantMessages', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.mocked(askAssistant).mockReset();
    vi.mocked(showErrorToast).mockClear();
    vi.mocked(showNoticeToast).mockClear();
    vi.mocked(showDestructiveAlert).mockClear();
  });

  it('replaces restored follow-ups during an ask and disables refreshed ones until cooldown ends', async () => {
    writeAssistantMessages(OWNER, [
      { id: 'question', role: 'user', content: '怎么玩', timestamp: 1 },
      { id: 'answer', role: 'assistant', content: '先组队', timestamp: 2 },
    ]);
    const quickQuestions = vi
      .fn(fakeAssistant.quickQuestions)
      .mockReturnValueOnce([{ id: 'team', text: '怎样组队', art: '/team.png' }])
      .mockReturnValue([
        { id: 'team', text: '怎样组队', art: '/team.png' },
        { id: 'vote', text: '怎样投票', art: '/vote.png' },
        { id: 'leader', text: '谁是队长', art: '/leader.png' },
        { id: 'quest', text: '任务怎么做', art: '/quest.png' },
        { id: 'role', text: '我是什么角色', art: '/role.png' },
        { id: 'win', text: '怎么赢', art: '/win.png' },
        { id: 'round', text: '一共几轮', art: '/round.png' },
      ]);
    answerWith({ kind: 'answered' }, ['队长选人']);
    render(
      <AssistantWindow
        {...OWNER}
        session={createFakeRoomLink(readySource.getSnapshot())}
        assistant={{ ...fakeAssistant, quickQuestions }}
        triggerPulse={false}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '小助手' }));
    const log = within(await screen.findByRole('log', { name: '聊天记录' }));
    fireEvent.click(log.getByRole('button', { name: '怎样组队' }));
    expect(sentBody().ask).toEqual({ kind: 'chat', text: '怎样组队' });
    expect(log.queryByRole('group', { name: '快捷追问' })).not.toBeInTheDocument();
    const followUp = await log.findByRole('button', { name: '怎样投票' });
    const grid = log.getByRole('group', { name: '快捷追问' });
    const replies = log.getAllByRole('article', { name: '小助手回复' });
    expect(replies).toHaveLength(2);
    const reply = replies[1]!;
    expect(reply).toHaveTextContent('队长选人');
    expect(reply).toAppearBefore(grid);
    expect(within(grid).getAllByRole('button')).toHaveLength(6);
    expect(followUp.querySelector('img')).toHaveAttribute('src', '/vote.png');
    expect(log.getByText('队长选人')).toAppearBefore(followUp);
    expect(followUp).toBeDisabled();
    expect(log.queryByRole('button', { name: '怎样组队' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '清空对话' }));
    act(confirmClearHistory);
    expect(log.getByText('等待入座')).toBeInTheDocument();
    expect(log.queryByText(/玩家视角|公开视角|这一轮，想问什么/)).toBeNull();
    expect(log.queryByRole('group', { name: '快捷追问' })).not.toBeInTheDocument();
    expect(log.getByRole('button', { name: '怎样投票' })).toBeDisabled();
  });

  it('sends a public question without reusing private history and blocks a stale player window', async () => {
    const player = { ...OWNER, gameType: 'werewolf' } as const;
    writeAssistantMessages(player, [
      { id: 'private', role: 'user', content: '我是预言家', timestamp: 1 },
    ]);
    const source = {
      getSnapshot: () =>
        readyLinkSnapshot<WerewolfView>(
          testIdentity('werewolf', { userId: USER, roomId: OWNER.roomId }),
          createRoomSnapshot(
            buildWerewolfTestView(
              { templateRoles: ['seer', 'wolf'], roster: {}, players: {} },
              USER,
            ),
            1,
          ),
        ),
    };
    const stale = renderHook(() =>
      useAssistantMessages(source, werewolfAssistant, true, player, vi.fn()),
    );
    act(() => stale.result.current.setInputText('继续'));
    await act(() => stale.result.current.handleSend());
    expect(askAssistant).not.toHaveBeenCalled();
    expect(showErrorToast).toHaveBeenCalled();
    stale.unmount();

    const viewer = { ...player, isSeated: false };
    const { result } = renderHook(() =>
      useAssistantMessages(source, werewolfAssistant, true, viewer, vi.fn()),
    );
    answerWith({ kind: 'cancelled' });
    act(() => result.current.setInputText('怎么获胜？'));
    await act(() => result.current.handleSend());
    expect(sentBody()).toMatchObject({
      context: { mySeat: null, myRoleId: null, boardRoleIds: ['seer', 'wolf'] },
      history: [],
      ask: { kind: 'chat', text: '怎么获胜？' },
    });
  });

  it('sends an earlier reply longer than the history limit cut to the shared length', async () => {
    const longReply = '长'.repeat(ASSISTANT_MAX_HISTORY_CONTENT_LENGTH + 500);
    writeAssistantMessages(OWNER, [
      { id: 'm1', role: 'user', content: '分析我的笔记', timestamp: 1 },
      { id: 'm2', role: 'assistant', content: longReply, timestamp: 2 },
    ]);
    answerWith({
      kind: 'failed',
      failure: { tone: 'notice', title: '问得太快了', message: '稍等' },
    });
    const { result } = renderReadyHook();

    act(() => result.current.setInputText('接着说'));
    await act(() => result.current.handleSend());

    const expected: AssistantHistoryMessage[] = [
      { role: 'user', content: '分析我的笔记' },
      { role: 'assistant', content: longReply.slice(0, ASSISTANT_MAX_HISTORY_CONTENT_LENGTH) },
    ];
    expect(sentBody()).toEqual({
      context: { seat: 0 },
      history: expected,
      ask: { kind: 'chat', text: '接着说' },
    });
  });

  it('removes the placeholder and shows a rule refusal as a notice', async () => {
    answerWith({
      kind: 'failed',
      failure: { tone: 'notice', title: '问得太快了', message: '稍等' },
    });
    const { result } = renderReadyHook();

    act(() => result.current.setInputText('你好'));
    await act(() => result.current.handleSend());

    expect(showNoticeToast).toHaveBeenCalledWith('问得太快了', '稍等');
    expect(result.current.messages.map(({ role, content }) => ({ role, content }))).toEqual([
      { role: 'user', content: '你好' },
    ]);
  });

  it('drops a reply cut off before [DONE] and tells the player', async () => {
    answerWith(
      { kind: 'failed', failure: { tone: 'error', title: '回答中断', message: '请稍后重试' } },
      ['说了一半'],
    );
    const { result } = renderReadyHook();

    act(() => result.current.setInputText('你好'));
    await act(() => result.current.handleSend());

    expect(showErrorToast).toHaveBeenCalledWith('回答中断', '请稍后重试');
    expect(result.current.messages.map(({ role }) => role)).toEqual(['user']);
  });

  it('keeps the text already shown when the ask is cancelled', async () => {
    answerWith({ kind: 'cancelled' }, ['一']);
    const { result } = renderReadyHook();

    act(() => result.current.setInputText('你好'));
    await act(() => result.current.handleSend());

    expect(showErrorToast).not.toHaveBeenCalled();
    expect(result.current.messages.map(({ role }) => role)).toEqual(['user']);
  });

  it('shows a completed reply in full', async () => {
    answerWith({ kind: 'answered' }, ['你', '好']);
    const { result } = renderReadyHook();

    act(() => result.current.setInputText('你好'));
    await act(() => result.current.handleSend());

    expect(result.current.inputText).toBe('');
    act(() => result.current.setInputText('冷却中写的新问题'));
    await act(() => result.current.handleSend());
    expect(result.current.inputText).toBe('冷却中写的新问题');
    await waitFor(() =>
      expect(result.current.messages.map(({ role, content }) => ({ role, content }))).toEqual([
        { role: 'user', content: '你好' },
        { role: 'assistant', content: '你好' },
      ]),
    );
  });

  it('does not refresh suggestions for the old perspective after unmount aborts a request', async () => {
    const refresh = vi.fn();
    answerUntilAborted();
    const { result, unmount } = renderHook(() =>
      useAssistantMessages(readySource, fakeAssistant, true, OWNER, refresh),
    );
    act(() => result.current.setInputText('分析当前局势'));
    act(() => void result.current.handleSend());
    unmount();
    await act(async () => {
      await vi.mocked(askAssistant).mock.results[0]?.value;
    });
    expect(sentSignal().aborted).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('refuses an ask from a stale room owner before changing chat or persistence state', async () => {
    const source = {
      getSnapshot: (): LinkSnapshot<WerewolfView> => idleLinkSnapshot<WerewolfView>(),
    };
    const onReplySettled = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() =>
      useAssistantMessages(
        source,
        werewolfAssistant,
        true,
        { gameType: 'werewolf', userId: 'user-1', roomId: 'room-1', isSeated: true },
        onReplySettled,
      ),
    );

    act(() => result.current.setInputText('分析当前局势'));
    await act(() => result.current.handleSend());

    // A context that cannot be built is a bug: reported (handleError), told to the player, not sent.
    expect(showErrorToast).toHaveBeenCalledWith('小助手暂时用不了', '请稍后重试');
    expect(fetchMock).not.toHaveBeenCalled();

    expect(result.current.messages).toEqual([]);
    expect(result.current.cooldownRemaining).toBe(0);
    expect(localStorage.length).toBe(0);
    expect(onReplySettled).not.toHaveBeenCalled();
  });

  it('stores no empty reply when the window goes before the first characters, so the next ask goes out', async () => {
    answerUntilAborted();
    const first = renderReadyHook();
    act(() => first.result.current.setInputText('你好'));
    act(() => void first.result.current.handleSend());
    expect(first.result.current.pendingReply?.content).toBe('');

    first.unmount();

    expect(
      readAssistantMessages(OWNER).messages.map(({ role, content }) => ({ role, content })),
    ).toEqual([{ role: 'user', content: '你好' }]);
    answerWith({ kind: 'answered' }, ['在']);
    const second = renderReadyHook();
    act(() => second.result.current.setInputText('还在吗'));
    await act(() => second.result.current.handleSend());

    expect(askAssistant).toHaveBeenCalledTimes(2);
    expect(sentBody(1).history).toEqual([{ role: 'user', content: '你好' }]);
  });

  it('keeps the text already shown when the window goes mid-reply', async () => {
    vi.useFakeTimers();
    answerUntilAborted(['一二三四']);
    const { result, unmount } = renderReadyHook();
    act(() => result.current.setInputText('你好'));
    act(() => void result.current.handleSend());
    // Past the save debounce: the question is already stored, so only the shown reply text makes
    // the unmount write (the case of leaving while a long answer is still typing).
    await act(() => vi.advanceTimersByTimeAsync(ASSISTANT_SAVE_DEBOUNCE_MS + 100));
    expect(readAssistantMessages(OWNER).messages.map(({ role }) => role)).toEqual(['user']);
    expect(result.current.pendingReply?.content).toBe('一二三四');
    expect(result.current.messages.map(({ role }) => role)).toEqual(['user']);

    unmount();

    expect(
      readAssistantMessages(OWNER).messages.map(({ role, content }) => ({ role, content })),
    ).toEqual([
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '一二三四' },
    ]);
  });

  // Clearing the history ends the ask in flight; its reply belongs to the cleared conversation.
  it.each([
    ['while the answer streams', () => answerUntilAborted(['一二三四'])],
    [
      'while the answer streams and the request ends a moment after the abort',
      () => answerUntilAborted(['一二三四五六七八九十'.repeat(20)], 100),
    ],
    [
      'while the finished answer is still typing out',
      () => answerWith({ kind: 'answered' }, ['一二三四五六七八九十'.repeat(20)]),
    ],
  ])('keeps nothing of a reply when the history is cleared %s', async (_case, answer) => {
    vi.useFakeTimers();
    answer();
    const { result, unmount } = renderReadyHook();
    act(() => result.current.setInputText('你好'));
    act(() => void result.current.handleSend());
    await act(() => vi.advanceTimersByTimeAsync(ASSISTANT_SAVE_DEBOUNCE_MS + 100));
    expect(readAssistantMessages(OWNER).messages.map(({ role }) => role)).toEqual(['user']);
    expect(result.current.pendingReply?.content).not.toBe('');

    act(() => result.current.handleClearHistory());
    act(() => confirmClearHistory());

    expect(sentSignal().aborted).toBe(true);
    expect(result.current.pendingReply).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(ASSISTANT_SAVE_DEBOUNCE_MS * 4));
    expect(result.current.messages).toEqual([]);
    expect(result.current.pendingReply).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(readAssistantMessages(OWNER).messages).toEqual([]);
    unmount();
    expect(readAssistantMessages(OWNER).messages).toEqual([]);
    expect(showErrorToast).not.toHaveBeenCalled();
  });

  it('opens a corrupt stored conversation empty and sends the next ask', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    storage.set(
      '@assistant:messages:avalon:user-1:room-1',
      JSON.stringify({
        version: 1,
        messages: [{ id: 'm1', role: 'assistant', content: '', timestamp: 1 }],
      }),
    );
    answerWith({ kind: 'answered' }, ['在']);
    const { result } = renderReadyHook();
    expect(result.current.messages).toEqual([]);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();

    act(() => result.current.setInputText('你好'));
    await act(() => result.current.handleSend());

    expect(askAssistant).toHaveBeenCalledTimes(1);
    expect(sentBody().history).toEqual([]);
  });

  // The read runs in a useState initializer (render), so it only reads; the corrupt entry is
  // logged and removed in an Effect. Strict Mode replays that Effect in development; the replay
  // finds the entry already removed (compare-and-delete, discardableEntry.ts) and logs nothing, so
  // there is one log in both.
  it.each([
    ['without Strict Mode', false, 1],
    ['under Strict Mode', true, 1],
  ])(
    'discards a corrupt stored conversation after mounting (%s)',
    (_case, strict, expectedLogs) => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const key = '@assistant:messages:avalon:user-1:room-1';
      storage.set(key, '{"version":1,"messages":[{"content":"私聊内容"');
      const { result } = renderHook(
        () => useAssistantMessages(readySource, fakeAssistant, true, OWNER, vi.fn()),
        { reactStrictMode: strict },
      );

      expect(result.current.messages).toEqual([]);
      expect(storage.getString(key)).toBeUndefined();
      expect(errorSpy).toHaveBeenCalledTimes(expectedLogs);
      expect(errorSpy).toHaveBeenCalledWith(
        '[Assistant] Stored assistant messages discarded',
        expect.objectContaining({ kind: 'invalid_json', roomId: 'room-1' }),
      );
      errorSpy.mockRestore();
    },
  );

  // The window's keys are one key group (useKeyGroup): the running key is busy, the rest held.
  it('keeps the send key busy and holds the quick keys while its ask runs, and frees them when it ends', async () => {
    answerUntilAborted(['一二']);
    const { result } = renderReadyHook();
    act(() => result.current.setInputText('你好'));
    act(() => pressSubmitKey(result.current.keys, result.current.keyOf('send')));

    expect(askAssistant).toHaveBeenCalledOnce();
    expect(lookOf(result.current, 'send')).toBe(KeyLook.busy);
    expect(lookOf(result.current, 'quick:怎么玩')).toBe(KeyLook.held);

    act(() => result.current.handleClearHistory());
    act(() => confirmClearHistory());
    await waitFor(() => expect(lookOf(result.current, 'send')).toBe(KeyLook.idle));
    expect(lookOf(result.current, 'quick:怎么玩')).toBe(KeyLook.idle);
  });

  it('holds every window key while an ask from outside the window runs', async () => {
    answerUntilAborted(['一二']);
    const { result } = renderReadyHook();
    act(() => result.current.setInputText('未写完'));
    act(() => result.current.sendAsk({ kind: 'chat' }, '外部提问'));
    expect(result.current.inputText).toBe('未写完');

    await waitFor(() => expect(askAssistant).toHaveBeenCalledOnce());
    expect(lookOf(result.current, 'send')).toBe(KeyLook.held);
    expect(lookOf(result.current, 'quick:怎么玩')).toBe(KeyLook.held);

    act(() => result.current.handleClearHistory());
    act(() => confirmClearHistory());
    await waitFor(() => expect(lookOf(result.current, 'send')).toBe(KeyLook.idle));
    expect(lookOf(result.current, 'quick:怎么玩')).toBe(KeyLook.idle);
  });

  it('keeps a quick question busy and holds the send key while its ask runs', () => {
    answerUntilAborted(['一二']);
    const { result } = renderReadyHook();
    act(() => result.current.setInputText('  手写草稿  '));
    act(() => pressSubmitKey(result.current.keys, result.current.keyOf('quick:怎么玩')));
    expect(result.current.inputText).toBe('  手写草稿  ');

    expect(askAssistant).toHaveBeenCalledOnce();
    expect(lookOf(result.current, 'quick:怎么玩')).toBe(KeyLook.busy);
    expect(lookOf(result.current, 'send')).toBe(KeyLook.held);
    expect(lookOf(result.current, 'quick:别的')).toBe(KeyLook.held);
  });
});
