/**
 * The Story Relay stage renders the viewer's task only: the passage number, the readiness roster
 * and the countdown live in the room information bar, and bot takeover lives in its roster sheet.
 * The previous passage opens by default and collapses to its last lines; the editor fills the
 * rest with its count inside; the dock is the full-width ready button.
 */

import {
  getStoryRelayTaskForSeat,
  getStoryRelayUserSeat,
  isBotSeat,
  storyRelayEngine,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ROOM_KEEP_ONLINE_TEXT } from '@/features/room/components/RoomWaitingCard';
import { useBotTakeover } from '@/features/room/controllers/useBotTakeover';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { rejectedRoomCommand } from '@/test-utils/roomCommand';
import {
  driveStoryRelayTestSeatCommand,
  playStoryRelayTestRound,
} from '@/test-utils/storyrelayState';
import { TESTIDS } from '@/testids';

import { StoryRelayStage } from '../StoryRelayStage';
import {
  botAnsweringState,
  createStoryRelayDriver,
  testStageSession,
} from './storyRelayStageFixtures';

beforeEach(() => {
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: { request: async (_name: string, _options: unknown, run: () => Promise<void>) => run() },
  });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks');
});

it('limits pasted text and retries the original bot manuscript after release', async () => {
  let state = botAnsweringState(null);
  const { session, submit } = testStageSession(state);
  let release!: () => void;
  session.dispatch.mockImplementation(async () => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return rejectedRoomCommand('拒绝');
  });
  const viewer = { isHost: true, userId: 'host', seat: getStoryRelayUserSeat(state, 'host') };
  expect(viewer.seat).toBeNull();
  const bots = renderHook(() =>
    useBotTakeover({
      viewer,
      isBotSeat: (seat) => isBotSeat(state.roster, seat),
      gameName: 'Story Relay',
    }),
  );
  const stage = () => (
    <StoryRelayStage
      state={state}
      effectiveSeat={bots.result.current.effectiveSeat}
      controlledSeat={bots.result.current.controlledSeat}
      userId="host"
      isHost
      remainingSeconds={80}
      isOverdue={false}
      session={session}
      submit={submit}
      openReview={vi.fn()}
    />
  );
  const view = render(stage(), { wrapper: keyGroupWrapper() });
  act(() => bots.result.current.takeOver(0));
  view.rerender(stage());
  const user = userEvent.setup();
  const editor = screen.getByRole('textbox');
  await user.click(editor);
  await user.paste('👩‍🚀'.repeat(51));
  expect(editor).toHaveValue('👩‍🚀'.repeat(50));
  expect(editor).toHaveAccessibleDescription('50 / 50');
  act(() => bots.result.current.release());
  view.rerender(stage());
  expect(bots.result.current.effectiveSeat).toBeNull();
  for (let seat = 0; seat < 4; seat++) {
    const task = getStoryRelayTaskForSeat(state, seat)!;
    const d = storyRelayEngine.decide(
      state,
      {
        type: 'storyrelay.task.ready.set',
        roundId: task.roundId,
        chainId: task.chainId,
        stepIndex: task.stepIndex,
        isReady: true,
      },
      {
        actor: { kind: 'user', userId: 'host' },
        controlledSeat: seat,
        commandId: `r${seat}`,
        nowMs: 2000,
        randomSeed: 'seed',
      },
    );
    if (d.kind === 'reject') throw new Error(d.reason);
    state = storyRelayEngine.normalize(d.events.reduce(storyRelayEngine.evolve, state));
  }
  expect(state.phase).toBe('settling');
  session.publishRoom(createRoomSnapshot(state, 2));
  view.rerender(stage());
  const checkCard = (title: string) => {
    const card = screen.getByTestId(TESTIDS.storyRelayWaitingCard);
    expect(card).toHaveTextContent(title);
    expect(card).toHaveTextContent(ROOM_KEEP_ONLINE_TEXT);
    expect(card).not.toHaveTextContent(/旁观中|已收稿|已交空白/);
    expect(bots.result.current.controlledSeat).toBeNull();
  };
  await waitFor(() => expect(session.dispatch).toHaveBeenCalledTimes(1));
  checkCard('正在自动收稿');
  await act(async () => release());
  const retry = await screen.findByRole('button', { name: '重试收稿' });
  checkCard('收稿失败');
  expect(session.dispatch).toHaveBeenCalledWith(
    expect.objectContaining({ text: '👩‍🚀'.repeat(50) }),
    expect.objectContaining({ controlledSeat: 0 }),
  );
  await user.click(retry);
  expect(session.dispatch).toHaveBeenCalledTimes(2);
  expect(session.dispatch.mock.calls[1]).toEqual(session.dispatch.mock.calls[0]);
  checkCard('正在自动收稿');
  await act(async () => release());
  checkCard('收稿失败');
});

function renderStage(state: StoryRelayState, effectiveSeat: number | null = 0) {
  const userId = effectiveSeat === null ? 'observer' : state.hostUserId;
  const { session, submit } = testStageSession(state, userId);
  render(
    <StoryRelayStage
      state={state}
      effectiveSeat={effectiveSeat}
      controlledSeat={null}
      userId={userId}
      isHost={userId === state.hostUserId}
      remainingSeconds={80}
      isOverdue={false}
      session={session}
      submit={submit}
      openReview={vi.fn()}
    />,
    { wrapper: keyGroupWrapper() },
  );
  return { submit, session };
}

function previousPassageOf(state: StoryRelayState): string {
  const previous = getStoryRelayTaskForSeat(state, 0)?.previousEntry;
  if (previous?.kind !== 'text') throw new Error('Seat 0 should continue a handed-in passage');
  return previous.text;
}

describe('StoryRelayStage', () => {
  it('waits for the deal before opening the editor', () => {
    const driver = createStoryRelayDriver({ wordSource: 'normal' });
    driver.beginWithHumans();
    renderStage(driver.read());
    expect(screen.getByText('正在抽题')).toBeVisible();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it.each([true, false])(
    'collects only an opening containing its selected prompt (valid: %s)',
    async (valid) => {
      const user = userEvent.setup();
      const driver = createStoryRelayDriver({ wordSource: 'absurd' });
      driver.beginWithHumans();
      driver.deal();
      const { session, submit } = testStageSession(driver.read());
      const stage = () => (
        <StoryRelayStage
          state={driver.read()}
          effectiveSeat={0}
          controlledSeat={null}
          userId="host"
          isHost
          remainingSeconds={80}
          isOverdue={false}
          session={session}
          submit={submit}
          openReview={vi.fn()}
        />
      );
      const view = render(stage(), { wrapper: keyGroupWrapper() });
      await user.click(screen.getByRole('radio', { name: '题词1' }));
      const text = valid ? '从前有个题词1走了过来。' : '从前有个题词2走了过来。';
      await user.type(screen.getByRole('textbox'), text);
      await user.click(screen.getByRole('button', { name: '准备好了' }));
      expect(submit).toHaveBeenCalledTimes(valid ? 1 : 0);
      driver.expire();
      session.publishRoom(createRoomSnapshot(driver.read(), 2));
      view.rerender(stage());
      await waitFor(() =>
        expect(session.dispatch).toHaveBeenCalledWith(
          expect.objectContaining(
            valid
              ? { type: 'storyrelay.text.submit', prompt: '题词1', text }
              : { type: 'storyrelay.task.empty.submit' },
          ),
          expect.objectContaining({ controlledSeat: null }),
        ),
      );
    },
  );

  it('heads the task with its step title, without a step label, a countdown or a takeover button', () => {
    renderStage(playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } }));
    expect(screen.getByRole('heading', { name: '故事续写' })).toBeInTheDocument();
    expect(screen.queryByText(/\d+:\d{2}/)).not.toBeInTheDocument();
    expect(screen.queryByText(/第 ?\d+ ?\/ ?\d+ ?[段棒]/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /机器人接管/ })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '故事续写' })).toHaveAccessibleDescription('0 / 50');
    expect(screen.getByRole('button', { name: '准备好了' })).toBeEnabled();
  });

  it('opens the previous passage by default and collapses it to its last lines', async () => {
    const user = userEvent.setup();
    const state = playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } });
    renderStage(state);
    const passage = previousPassageOf(state);
    expect(screen.getByTestId('storyrelay-previous-entry')).toHaveTextContent(passage);
    expect(screen.getByText('收起')).toBeInTheDocument();

    await user.click(screen.getByText('上一段'));
    expect(screen.getByText('展开')).toBeInTheDocument();
    expect(screen.getAllByText(passage)).toHaveLength(2);
  });

  it('readies the passage from the dock', async () => {
    const user = userEvent.setup();
    const { submit } = renderStage(
      playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }),
    );
    await user.type(screen.getByRole('textbox', { name: '故事开头' }), '从前有座山');
    expect(screen.getByRole('textbox', { name: '故事开头' })).toHaveAccessibleDescription('5 / 50');
    await user.click(screen.getByRole('button', { name: '准备好了' }));
    expect(submit).toHaveBeenCalledWith(
      '更新准备状态',
      expect.objectContaining({ type: 'storyrelay.task.ready.set', isReady: true }),
      { actionKey: 'storyrelay-task-ready', controlledSeat: null },
    );
  });

  it('collects in a waiting card instead of the editor while settling', () => {
    renderStage(playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'settling' } }));
    expect(screen.queryByRole('button', { name: /准备/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId(TESTIDS.storyRelayEditor)).not.toBeInTheDocument();
    const card = screen.getByTestId(TESTIDS.storyRelayWaitingCard);
    expect(card).toHaveTextContent('正在自动收稿');
    // Seat 0 has not handed in yet: no own-status pill (待收稿 is a roster tag, not a stage label).
    expect(card).not.toHaveTextContent('已收稿');
    expect(card).toHaveTextContent(ROOM_KEEP_ONLINE_TEXT);
  });

  it('shows the viewer’s collected entry on the settling card', () => {
    const settling = playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'settling' } });
    renderStage(
      driveStoryRelayTestSeatCommand(
        settling,
        0,
        { type: 'storyrelay.text.submit', text: '我写完了' },
        0,
      ),
    );
    expect(screen.getByTestId(TESTIDS.storyRelayWaitingCard)).toHaveTextContent('已收稿');
  });

  it('gives a spectator its own card without the keep-online reminder', () => {
    const { session } = renderStage(
      playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'settling' } }),
      null,
    );
    const card = screen.getByTestId(TESTIDS.storyRelayWaitingCard);
    expect(card).toHaveTextContent('旁观中');
    expect(card).toHaveTextContent('等待故事揭晓');
    expect(card).not.toHaveTextContent(ROOM_KEEP_ONLINE_TEXT);
    expect(session.dispatch).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '重试收稿' })).toBeNull();
  });

  it.each([
    [1, '马上交换任务，请不要透露刚才看到的内容。'],
    [3, '所有故事写完，马上揭晓。'],
  ])('hands over after step %s with its own explanation', (stepIndex, detail) => {
    renderStage(playStoryRelayTestRound({ stopAt: { stepIndex, phase: 'transition' } }));
    const card = screen.getByTestId(TESTIDS.storyRelayWaitingCard);
    expect(screen.getByRole('heading', { name: '本棒已结束' })).toBeInTheDocument();
    expect(card).toHaveTextContent(detail);
    expect(card).toHaveTextContent('已收稿');
    expect(card).not.toHaveTextContent(ROOM_KEEP_ONLINE_TEXT);
  });

  it('tells a spectator the entries are in during the hand-over', () => {
    renderStage(playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'transition' } }), null);
    expect(screen.getByTestId(TESTIDS.storyRelayWaitingCard)).toHaveTextContent('全部收稿');
  });

  it('collects the passage typed before the phase closed', async () => {
    const user = userEvent.setup();
    const answering = playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
    const { session, submit } = testStageSession(answering);
    const stage = (state: StoryRelayState) => (
      <StoryRelayStage
        state={state}
        effectiveSeat={0}
        controlledSeat={null}
        userId="host-1"
        isHost
        remainingSeconds={80}
        isOverdue={false}
        session={session}
        submit={submit}
        openReview={vi.fn()}
      />
    );
    const view = render(stage(answering), { wrapper: keyGroupWrapper() });
    await user.type(screen.getByRole('textbox', { name: '故事开头' }), '从前有座山');

    const settling = [0, 1, 2, 3].reduce(
      (state, seat) =>
        driveStoryRelayTestSeatCommand(
          state,
          seat,
          { type: 'storyrelay.task.ready.set', isReady: true },
          0,
        ),
      answering,
    );
    expect(settling.phase).toBe('settling');
    session.publishRoom(createRoomSnapshot(settling, 2));
    view.rerender(stage(settling));

    expect(screen.queryByTestId(TESTIDS.storyRelayEditor)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(session.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'storyrelay.text.submit', text: '从前有座山' }),
        expect.objectContaining({ controlledSeat: null }),
      ),
    );
  });

  it('turns a failed collection into one danger card with the only retry key', async () => {
    const settling = playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'settling' } });
    const { session, submit } = testStageSession(settling);
    session.dispatch.mockImplementation(async () => rejectedRoomCommand('拒绝'));
    render(
      <StoryRelayStage
        state={settling}
        effectiveSeat={0}
        controlledSeat={null}
        userId="host-1"
        isHost
        remainingSeconds={80}
        isOverdue={false}
        session={session}
        submit={submit}
        openReview={vi.fn()}
      />,
      { wrapper: keyGroupWrapper() },
    );
    const card = await screen.findByText('收稿失败');
    expect(card.closest(`[data-testid="${TESTIDS.storyRelayWaitingCard}"]`)).toHaveAttribute(
      'data-tone',
      'danger',
    );
    expect(screen.getAllByRole('button', { name: '重试收稿' })).toHaveLength(1);
    expect(screen.getByTestId(TESTIDS.storyRelayWaitingCard)).not.toHaveTextContent('已收稿');
  });
});
