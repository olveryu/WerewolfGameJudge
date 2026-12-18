/**
 * The Pictionary stage renders the viewer's task only: the step, the roster and the countdown
 * live in the room information bar. The text task keeps a one-line answer form in its footer
 * (Enter submits); the drawing task shows the text to draw as one compact card over the canvas.
 */

import {
  createPictionaryCommand,
  decidePictionaryCommand,
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryTaskForSeat,
  getPictionaryUserSeat,
  isBotSeat,
  type PictionaryCommandInput,
  pictionaryEngine,
  type PictionaryPublicCommand,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AlertHost } from '@/components/AlertHost';
import { ROOM_KEEP_ONLINE_TEXT } from '@/features/room/components/RoomWaitingCard';
import { useBotTakeover } from '@/features/room/controllers/useBotTakeover';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import * as drawings from '@/games/pictionary/services/finalDrawings';
import { pictionaryMediaTransport } from '@/games/pictionary/services/pictionaryMediaTransport';
import * as replay from '@/games/pictionary/services/pictionaryReplayTransport';
import * as renderer from '@/games/pictionary/services/renderPictionaryDrawing';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import {
  drivePictionaryTestCommand,
  pictionaryTestText,
  playPictionaryTestRound,
  settlePictionaryTestDeadline,
} from '@/test-utils/pictionaryState';
import { rejectedRoomCommand, successfulRoomCommand } from '@/test-utils/roomCommand';
import { TESTIDS } from '@/testids';
import { alertStore } from '@/utils/alert';

import { PictionaryStage } from '../PictionaryStage';

beforeEach(() => {
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: async (_name: string, _options: LockOptions, run: () => Promise<void>) => run(),
    },
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'locks');
});

type Submit = ReadyRoomSession<PictionaryState, PictionaryPublicCommand>['submit'];

function renderStage(
  state: PictionaryState,
  submit: Submit,
  {
    effectiveSeat = 0,
    isRejected = false,
  }: { effectiveSeat?: number | null; isRejected?: boolean } = {},
) {
  const userId = effectiveSeat === null ? 'spectator' : state.hostUserId;
  const session = createFakeRoomLink<PictionaryState, PictionaryPublicCommand>(
    readyLinkSnapshot(
      testIdentity('pictionary', {
        hostUserId: state.hostUserId,
        roomCode: state.roomCode,
        userId,
      }),
      createRoomSnapshot(state, 1),
    ),
    async () => (isRejected ? rejectedRoomCommand('拒绝') : successfulRoomCommand(state)),
  );
  return render(
    <PictionaryStage
      state={state}
      effectiveSeat={effectiveSeat}
      controlledSeat={null}
      userId={userId}
      isHost={userId === state.hostUserId}
      remainingSeconds={30}
      isOverdue={false}
      session={session}
      submit={submit}
      openReview={vi.fn()}
    />,
    { wrapper: keyGroupWrapper() },
  );
}

describe('PictionaryStage', () => {
  it.each(['normal', 'late', 'captured', 'erased'] as const)(
    'limits clearing to the editable drawing task: %s',
    async (mode) => {
      const claims: AbortSignal[] = [];
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: {
          request: async (_name: string, options: LockOptions, run: () => Promise<void>) => {
            if (options.mode === 'shared' && options.signal) claims.push(options.signal);
            return run();
          },
        },
      });
      const png = new Blob(['original'], { type: 'image/png' });
      vi.spyOn(renderer, 'hasPictionaryInk').mockReturnValue(mode !== 'erased');
      const renderPng = vi.spyOn(renderer, 'renderPictionaryDrawing').mockResolvedValue(png);
      vi.spyOn(drawings, 'claimFinalDrawing').mockImplementation(async (scope, candidate) =>
        candidate ? { scope, ...candidate, createdAt: Date.now() } : null,
      );
      vi.spyOn(replay, 'uploadPictionaryReplay').mockResolvedValue(undefined);
      const upload = vi
        .spyOn(pictionaryMediaTransport, 'uploadDrawing')
        .mockImplementation(() => new Promise(() => {}));
      const answering = playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } });
      const settling = playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'settling' } });
      const identity = testIdentity('pictionary', {
        hostUserId: answering.hostUserId,
        roomCode: answering.roomCode,
      });
      const session = createFakeRoomLink<PictionaryState, PictionaryPublicCommand>(
        readyLinkSnapshot(identity, createRoomSnapshot(answering, 10)),
      );
      let applied = settling;
      session.dispatch.mockImplementation(async (command, options) => {
        const d = decidePictionaryCommand(applied, command, {
          actor: { kind: 'user', userId: identity.userId },
          controlledSeat: options.controlledSeat,
          // Answering is untimed: any moment after collection opened.
          nowMs: 100_000,
          commandId: 'probe',
          randomSeed: 's',
        });
        if (d.kind === 'reject') throw new Error(d.reason);
        applied = pictionaryEngine.normalize(d.events.reduce(pictionaryEngine.evolve, applied));
        session.publishRoom(createRoomSnapshot(applied, 12));
        return successfulRoomCommand(applied);
      });
      const stage = (state: PictionaryState) => (
        <>
          <AlertHost />
          <PictionaryStage
            state={state}
            effectiveSeat={0}
            controlledSeat={null}
            userId={identity.userId}
            isHost
            remainingSeconds={30}
            isOverdue={false}
            session={session}
            submit={vi.fn<Submit>()}
            openReview={vi.fn()}
          />
        </>
      );
      const view = render(stage(answering), { wrapper: keyGroupWrapper() });
      const canvas = screen.getByTestId(TESTIDS.pictionaryDrawingCanvas);
      Object.defineProperty(canvas, 'setPointerCapture', { value: vi.fn() });
      vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 300));
      fireEvent.pointerDown(canvas, {
        pointerId: 7,
        pointerType: 'touch',
        clientX: 20,
        clientY: 20,
      });
      fireEvent.pointerUp(canvas, { pointerId: 7, pointerType: 'touch', clientX: 40, clientY: 40 });
      expect(claims).toHaveLength(1);
      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: '选择工具，当前画笔' }));
      await user.click(await screen.findByRole('button', { name: '清空画布' }));
      const confirm = await screen.findByRole('button', { name: '清空' });
      const body = alertStore.getSnapshot()?.body;
      if (body?.kind !== 'keys' || body.keys.kind !== 'confirm')
        throw new Error('Missing clear confirmation');
      if (mode === 'normal') await user.click(confirm);
      const snapshot = readyLinkSnapshot(identity, createRoomSnapshot(settling, 11), {
        pendingDurableCount: mode === 'captured' ? 0 : 1,
      });
      session.publish(snapshot);
      view.rerender(stage(settling));
      if (mode === 'captured') await waitFor(() => expect(upload).toHaveBeenCalledOnce());
      else expect(session.dispatch).not.toHaveBeenCalled();
      expect(alertStore.getSnapshot()).toBeNull();
      if (mode !== 'normal') act(() => body.keys.confirm?.onPress());
      expect(claims[0]!.aborted).toBe(mode === 'normal');
      if (mode !== 'captured')
        await act(async () => session.publish({ ...snapshot, pendingDurableCount: 0 }));
      await waitFor(() => expect(session.dispatch).toHaveBeenCalledOnce());
      expect(session.dispatch.mock.calls[0]![0].type).toBe(
        mode === 'normal' || mode === 'erased'
          ? 'pictionary.task.empty.submit'
          : 'pictionary.drawing.reserve',
      );
      if (mode === 'normal' || mode === 'erased') {
        expect(claims[0]!.aborted).toBe(true);
        expect(getPictionaryTaskForSeat(applied, 0)?.chain.entries[1]?.kind).toBe('missed');
        expect(upload).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(upload).toHaveBeenCalledOnce());
        expect(renderPng.mock.calls[0]![0]).toHaveLength(1);
        expect(upload.mock.calls[0]![2]).toBe(png);
      }
    },
  );
  it.each(['released', 'held', 'spectator'])(
    'shows retry by bot collection ownership: %s',
    async (mode) => {
      let state = pictionaryEngine.createInitialState(
        { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers: 4 },
        { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'init' },
      );
      let seq = 0;
      function apply(command: PictionaryCommandInput, controlledSeat: number | null = null) {
        const d = decidePictionaryCommand(
          state,
          createPictionaryCommand(state, command, controlledSeat),
          {
            actor: { kind: 'user', userId: 'host' },
            controlledSeat,
            nowMs: 2000,
            commandId: `c${++seq}`,
            randomSeed: 'seed',
          },
        );
        if (d.kind === 'reject') throw new Error(d.reason);
        state = pictionaryEngine.normalize(d.events.reduce(pictionaryEngine.evolve, state));
      }
      apply({ type: 'room.seat.fillBots' });
      apply({ type: 'pictionary.game.begin' });
      const isHost = mode !== 'spectator';
      const userId = isHost ? 'host' : 'observer';
      const viewer = { isHost, userId, seat: getPictionaryUserSeat(state, userId) };
      expect(viewer.seat).toBeNull();
      const bots = renderHook(() =>
        useBotTakeover({
          viewer,
          isBotSeat: (seat) => isBotSeat(state.roster, seat),
          gameName: 'Pictionary',
        }),
      );
      const session = createFakeRoomLink<PictionaryState, PictionaryPublicCommand>(
        readyLinkSnapshot(testIdentity('pictionary', { userId }), createRoomSnapshot(state, seq)),
        async (_, options) =>
          options.controlledSeat === 0 ? rejectedRoomCommand('拒绝') : successfulRoomCommand(state),
      );
      const stage = () => (
        <PictionaryStage
          state={state}
          effectiveSeat={bots.result.current.effectiveSeat}
          controlledSeat={bots.result.current.controlledSeat}
          userId={userId}
          isHost={isHost}
          remainingSeconds={30}
          isOverdue={false}
          session={session}
          submit={vi.fn<Submit>()}
          openReview={vi.fn()}
        />
      );
      const view = render(stage(), { wrapper: keyGroupWrapper() });
      if (isHost) {
        act(() => bots.result.current.takeOver(0));
        view.rerender(stage());
        await userEvent.setup().type(screen.getByRole('textbox'), '机器人题目');
        if (mode === 'released') {
          act(() => bots.result.current.release());
          view.rerender(stage());
          expect(bots.result.current.effectiveSeat).toBeNull();
        }
      }
      for (let seat = 0; seat < 4; seat++)
        apply({ type: 'pictionary.task.ready.set', isReady: true }, seat);
      // Every seat done armed the 5 s countdown; its expiry opens the collection.
      expect(state.phase).toBe('answering');
      state = settlePictionaryTestDeadline(state);
      expect(state.phase).toBe('settling');
      session.publishRoom(createRoomSnapshot(state, seq));
      view.rerender(stage());
      await act(async () => {
        await Promise.resolve();
      });
      const retry = screen.queryByRole('button', { name: '重试发送' });
      if (!isHost) {
        expect(session.dispatch).not.toHaveBeenCalled();
        expect(retry).toBeNull();
        expect(screen.getByText('正在旁观接龙')).toBeVisible();
        return;
      }
      expect(session.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ text: '机器人题目' }),
        expect.objectContaining({ controlledSeat: 0 }),
      );
      expect(screen.getByText('内容发送失败')).toBeVisible();
      await userEvent.setup().click(screen.getByRole('button', { name: '重试发送' }));
      expect(
        session.dispatch.mock.calls.filter(([, options]) => options.controlledSeat === 0),
      ).toHaveLength(2);
      expect(bots.result.current.controlledSeat).toBe(mode === 'released' ? null : 0);
    },
  );

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the opening prompt task without a step label or countdown of its own', () => {
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
    renderStage(state, vi.fn<Submit>());
    expect(screen.getByRole('heading', { name: '写下一个题目' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '接龙题目' })).toHaveAttribute(
      'placeholder',
      expect.stringMatching(/^例如：/),
    );
    expect(screen.getByTestId(TESTIDS.pictionaryTextSubmitButton)).toBeDisabled();
    expect(screen.queryByText(/\d+:\d{2}/)).not.toBeInTheDocument();
    expect(screen.queryByText(/第 ?\d+ ?\/ ?\d+ ?棒/)).not.toBeInTheDocument();
  });

  it('marks the task done when Enter submits a valid text', async () => {
    const user = userEvent.setup();
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
    const submit = vi.fn<Submit>().mockResolvedValue(true);
    renderStage(state, submit);
    await user.type(screen.getByRole('textbox', { name: '接龙题目' }), '月球上的猫{Enter}');
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith(
      '完成编辑',
      expect.objectContaining({ type: 'pictionary.task.ready.set', isReady: true }),
      { actionKey: 'pictionary-task-ready', controlledSeat: null, durable: true },
    );
  });

  it('heads the drawing step with the text to draw as its lead line', () => {
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } });
    const previousEntry = getPictionaryTaskForSeat(state, 0)?.previousEntry;
    if (previousEntry?.kind !== 'text') throw new Error('Seat 0 should draw a handed-in text');
    expect(previousEntry.text).toBe(pictionaryTestText(0, previousEntry.authorSeat));
    renderStage(state, vi.fn<Submit>());
    expect(screen.getByRole('heading', { level: 2, name: '把这句话画出来' })).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.roomTaskHeadingContent)).toHaveTextContent(
      previousEntry.text,
    );
    expect(screen.getByTestId(TESTIDS.pictionaryDrawingCanvas)).toBeInTheDocument();
  });

  it('heads the guess step and names its field by the task', () => {
    renderStage(
      playPictionaryTestRound({ stopAt: { stepIndex: 2, phase: 'answering' } }),
      vi.fn<Submit>(),
    );
    expect(screen.getByRole('heading', { name: '猜猜画的是什么' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '看图猜词答案' })).toHaveAttribute(
      'placeholder',
      '写下你的猜测',
    );
  });

  it('asks for a free drawing when the previous text is missing', () => {
    renderStage(
      playPictionaryTestRound({
        missedSeats: [[0, 1, 2, 3]],
        stopAt: { stepIndex: 1, phase: 'answering' },
      }),
      vi.fn<Submit>(),
    );
    expect(screen.getByRole('heading', { name: '上一棒未完成' })).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.roomTaskHeadingContent)).toHaveTextContent('请自由发挥');
  });

  it('asks for a new prompt without a drawing when the previous drawing is missing', () => {
    renderStage(
      playPictionaryTestRound({
        missedSeats: [[], [0, 1, 2, 3]],
        stopAt: { stepIndex: 2, phase: 'answering' },
      }),
      vi.fn<Submit>(),
    );
    expect(screen.getByRole('heading', { name: '上一棒未完成，请自由发挥' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '接龙题目' })).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('shows the submitted line once the seat is done', () => {
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
    renderStage({ ...state, readySeats: [0] }, vi.fn<Submit>());
    expect(screen.getByTestId(TESTIDS.pictionaryReadyStatus)).toHaveTextContent(
      '已提交，等待其他玩家',
    );
  });

  describe('settle countdown beside the key', () => {
    /** Every seat marks its task done at 10 ms: answering stays open, armed to 5010 ms. */
    const armedAt = (stepIndex: number) => {
      const answering = playPictionaryTestRound({ stopAt: { stepIndex, phase: 'answering' } });
      expect(answering.deadlineAt).toBeNull();
      const armed = [0, 1, 2, 3].reduce(
        (state, seat) =>
          drivePictionaryTestCommand(
            state,
            { type: 'pictionary.task.ready.set', isReady: true },
            seat,
            10,
          ),
        answering,
      );
      expect(armed.phase).toBe('answering');
      expect(armed.deadlineAt).toBe(5_010);
      return armed;
    };

    beforeEach(() => {
      vi.spyOn(Date, 'now').mockReturnValue(2_010);
    });

    it('shows no countdown while a step is untimed and someone is still editing', () => {
      const state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
      renderStage({ ...state, readySeats: [0] }, vi.fn<Submit>());
      expect(screen.queryByTestId(TESTIDS.roomReadySettleCountdown)).not.toBeInTheDocument();
      expect(screen.getByTestId(TESTIDS.pictionaryReadyStatus)).toBeInTheDocument();
    });

    it.each([
      [0, TESTIDS.pictionaryTextSubmitButton],
      [1, TESTIDS.pictionaryDrawingSubmitButton],
    ])(
      'counts down beside 继续编辑 once every seat is done at step %s',
      (stepIndex, submitButton) => {
        renderStage(armedAt(stepIndex), vi.fn<Submit>());
        expect(screen.getByTestId(TESTIDS.roomReadySettleCountdown).textContent).toBe(
          '已全部完成，3 秒后交稿',
        );
        expect(screen.queryByTestId(TESTIDS.pictionaryReadyStatus)).not.toBeInTheDocument();
        const key = screen.getByTestId(submitButton);
        expect(key).toHaveTextContent('继续编辑');
        expect(key).toBeEnabled();
      },
    );

    it('withdraws the seat with 继续编辑 during the countdown', async () => {
      const submit = vi.fn<Submit>().mockResolvedValue(true);
      renderStage(armedAt(0), submit);
      await userEvent.setup().click(screen.getByTestId(TESTIDS.pictionaryTextSubmitButton));
      expect(submit).toHaveBeenCalledWith(
        '继续编辑',
        expect.objectContaining({ type: 'pictionary.task.ready.set', isReady: false }),
        expect.objectContaining({ actionKey: 'pictionary-task-ready' }),
      );
    });
  });

  it.each([
    [0, '下一棒：画画', true],
    [1, '下一棒：猜词', true],
    [3, '即将揭晓画册', false],
  ])('hands over after step %s as %s', (stepIndex, title, hasDetail) => {
    renderStage(
      playPictionaryTestRound({ stopAt: { stepIndex, phase: 'transition' } }),
      vi.fn<Submit>(),
    );
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    const card = screen.getByTestId(TESTIDS.pictionaryWaitingCard);
    expect(card.textContent?.includes('马上交换任务，请不要透露刚才看到的内容。')).toBe(hasDetail);
    expect(card).not.toHaveTextContent(ROOM_KEEP_ONLINE_TEXT);
  });

  it('collects the seat’s entry in a waiting card that asks to stay online', async () => {
    renderStage(
      playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'settling' } }),
      vi.fn<Submit>(),
    );
    const card = screen.getByTestId(TESTIDS.pictionaryWaitingCard);
    expect(card).toHaveTextContent(ROOM_KEEP_ONLINE_TEXT);
    expect(
      await screen.findByRole('heading', { name: '你的内容已处理，正在等待其他玩家' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.pictionaryWaitingCard)).toHaveAttribute(
      'data-tone',
      'success',
    );
  });

  it('turns a failed collection into a danger card with the retry key', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderStage(
      playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'settling' } }),
      vi.fn<Submit>(),
      { isRejected: true },
    );
    expect(await screen.findByRole('heading', { name: '内容发送失败' })).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.pictionaryWaitingCard)).toHaveAttribute(
      'data-tone',
      'danger',
    );
    expect(screen.getAllByRole('button', { name: '重试发送' })).toHaveLength(1);
  });

  it('gives a spectator its own card without the keep-online reminder', () => {
    renderStage(
      playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'settling' } }),
      vi.fn<Submit>(),
      { effectiveSeat: null },
    );
    const card = screen.getByTestId(TESTIDS.pictionaryWaitingCard);
    expect(card).toHaveTextContent('正在旁观接龙');
    expect(card).not.toHaveTextContent(ROOM_KEEP_ONLINE_TEXT);
  });
});
