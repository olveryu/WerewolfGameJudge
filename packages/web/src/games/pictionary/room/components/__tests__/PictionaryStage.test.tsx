/**
 * The stage shows the viewer's task and submission controls. The room bar owns progress.
 */

import {
  getPictionaryTaskForSeat,
  type PictionaryPublicCommand,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ROOM_KEEP_ONLINE_TEXT } from '@/features/room/components/RoomWaitingCard';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { pictionaryMediaTransport } from '@/games/pictionary/services/pictionaryMediaTransport';
import * as renderer from '@/games/pictionary/services/renderPictionaryDrawing';
import { apiClient } from '@/platform/http/client';
import { storage } from '@/platform/storage/localStorage';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import {
  drivePictionaryTestCommand,
  PICTIONARY_TEST_PLAYER_NAMES,
  pictionaryTestText,
  playPictionaryTestRound,
} from '@/test-utils/pictionaryState';
import { successfulRoomCommand } from '@/test-utils/roomCommand';
import { TESTIDS } from '@/testids';

import { PictionaryStage } from '../PictionaryStage';
beforeEach(() => {
  for (const key of storage.keys('stage-work:')) storage.remove(key);
});

type Submit = ReadyRoomSession<PictionaryState, PictionaryPublicCommand>['submit'];

function renderStage(
  state: PictionaryState,
  submit: Submit,
  { effectiveSeat = 0 }: { effectiveSeat?: number | null } = {},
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
    async () => successfulRoomCommand(state),
  );
  return render(
    <PictionaryStage
      roomId="test-room"
      state={state}
      effectiveSeat={effectiveSeat}
      controlledSeat={null}
      userId={userId}
      isHost={userId === state.hostUserId}
      remainingSeconds={30}
      isOverdue={false}
      session={session}
      submit={submit}
      submitSequence={vi.fn()}
      openReview={vi.fn()}
    />,
    { wrapper: keyGroupWrapper() },
  );
}

describe('PictionaryStage', () => {
  it('does not send a blank for an unselected opening prompt', async () => {
    const submit = vi.fn<Submit>(async () => true);
    const options = { wordSource: 'normal', stageLimitSeconds: 30 } as const;
    renderStage(
      playPictionaryTestRound({ ...options, stopAt: { stepIndex: 0, phase: 'answering' } }),
      submit,
    ).unmount();
    renderStage(
      playPictionaryTestRound({
        ...options,
        timedOutSeats: [[0]],
        stopAt: { stepIndex: 0, phase: 'collecting' },
      }),
      submit,
    );
    expect(await screen.findByText(/没有选定本席候选题/)).toBeVisible();
    expect(submit).not.toHaveBeenCalled();
  });
  it('submits only the selected private opening prompt in bank mode', async () => {
    const state = playPictionaryTestRound({
      wordSource: 'absurd',
      stopAt: { stepIndex: 0, phase: 'answering' },
    });
    const submit = vi.fn<Submit>(async () => true);
    renderStage(state, submit);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    const ready = screen.getByRole('button', { name: '完成编辑' });
    expect(ready).toBeDisabled();
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: '题词1' }));
    expect(screen.getByRole('radio', { checked: true })).toHaveTextContent('题词1');
    expect(submit).not.toHaveBeenCalled();
    await user.click(ready);
    expect(submit).toHaveBeenCalledWith(
      '完成编辑',
      expect.objectContaining({ type: 'pictionary.task.ready', ready: true }),
      expect.objectContaining({ controlledSeat: null }),
    );
  });

  it('keeps the frozen drawing on upload failure and retries with a fresh reservation', async () => {
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } });
    const session = createFakeRoomLink<PictionaryState, PictionaryPublicCommand>(
      readyLinkSnapshot(
        testIdentity('pictionary', { hostUserId: state.hostUserId, roomCode: state.roomCode }),
        createRoomSnapshot(state, 1),
      ),
    );
    const png = new Blob(['drawing'], { type: 'image/png' });
    vi.spyOn(renderer, 'hasPictionaryInk').mockReturnValue(true);
    vi.spyOn(renderer, 'renderPictionaryDrawing').mockResolvedValue(png);
    vi.spyOn(apiClient, 'json').mockResolvedValue({ success: true });
    const upload = vi
      .spyOn(pictionaryMediaTransport, 'uploadDrawing')
      .mockRejectedValue(new Error('offline'));
    const reservations: string[] = [];
    const failures: unknown[] = [];
    let current = state;
    const submitSequence: ReadyRoomSession<
      PictionaryState,
      PictionaryPublicCommand
    >['submitSequence'] = async (_label, _options, work) => {
      try {
        return await work(async (_label, command, options) => {
          expect(command.type).toBe('pictionary.drawing.reserve');
          expect(options.controlledSeat).toBeNull();
          current = drivePictionaryTestCommand(
            current,
            { type: 'pictionary.drawing.reserve' },
            0,
            20000 + reservations.length,
          );
          reservations.push(current.reservations[0]!.submissionId);
          options.onCommitted?.(current);
          session.publishRoom(createRoomSnapshot(current, 1 + reservations.length));
          return true;
        });
      } catch (error) {
        failures.push(error);
        return false;
      }
    };
    const stage = (state: PictionaryState) => (
      <PictionaryStage
        roomId="test-room"
        state={state}
        effectiveSeat={0}
        controlledSeat={null}
        userId={state.hostUserId}
        isHost
        remainingSeconds={null}
        isOverdue={false}
        session={session}
        submit={vi.fn()}
        submitSequence={submitSequence}
        openReview={vi.fn()}
      />
    );
    const view = render(stage(state), { wrapper: keyGroupWrapper() });
    const canvas = screen.getByTestId(TESTIDS.pictionaryDrawingCanvas);
    Object.defineProperty(canvas, 'setPointerCapture', { value: vi.fn() });
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 300));
    fireEvent.pointerDown(canvas, { pointerId: 1, pointerType: 'touch', clientX: 20, clientY: 20 });
    fireEvent.pointerUp(canvas, { pointerId: 1, pointerType: 'touch', clientX: 40, clientY: 40 });
    expect(upload).not.toHaveBeenCalled();
    current = playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'collecting' } });
    view.rerender(stage(current));
    const user = userEvent.setup();
    for (let i = 0; i < 2; i += 1) {
      if (i > 0) await user.click(screen.getByRole('button', { name: '重新上传' }));
      await waitFor(() => expect(failures).toHaveLength(i + 1));
      expect(upload).toHaveBeenNthCalledWith(
        i + 1,
        state.roomCode,
        reservations[i],
        png,
        null,
        expect.any(AbortSignal),
      );
    }
    expect(new Set(reservations).size).toBe(2);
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

  it('submits text only through the completion button, not Enter', async () => {
    const user = userEvent.setup();
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
    const submit = vi.fn<Submit>().mockResolvedValue(true);
    renderStage(state, submit);
    await user.type(screen.getByRole('textbox', { name: '接龙题目' }), '月球上的猫{Enter}');
    expect(submit).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '完成编辑' }));
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith(
      '完成编辑',
      expect.objectContaining({ type: 'pictionary.task.ready', ready: true }),
      { actionKey: 'pictionary-task-ready', controlledSeat: null },
    );
  });

  it('heads the drawing step with the text to draw as its lead line', () => {
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } });
    const previousEntry = getPictionaryTaskForSeat(state, 0)?.previousEntry;
    if (previousEntry?.kind !== 'text') throw new Error('Seat 0 should draw a handed-in text');
    expect(previousEntry.text).toBe(pictionaryTestText(0, previousEntry.authorSeat));
    renderStage(state, vi.fn<Submit>());
    expect(screen.getByRole('heading', { level: 2, name: '把这句话画出来' })).toBeInTheDocument();
    expect(
      screen.getByText(
        `第 1 棒 · ${PICTIONARY_TEST_PLAYER_NAMES[previousEntry.authorSeat]} 的文字`,
      ),
    ).toBeVisible();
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

  it('allows a free drawing after an expired word-bank prompt', () => {
    renderStage(
      playPictionaryTestRound({
        wordSource: 'normal',
        stageLimitSeconds: 60,
        timedOutSeats: [[0, 1, 2, 3]],
        stopAt: { stepIndex: 1, phase: 'answering' },
      }),
      vi.fn<Submit>(),
    );
    expect(screen.getByRole('heading', { name: '上一棒未提交' })).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.roomTaskHeadingContent)).toHaveTextContent('请自由发挥');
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

  it('withdraws readiness before reopening a local revision', async () => {
    const user = userEvent.setup();
    const initial = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
    const state = drivePictionaryTestCommand(
      initial,
      { type: 'pictionary.task.ready', roundId: initial.roundId!, stepIndex: 0, ready: true },
      0,
      1,
    );
    const submit = vi.fn<Submit>().mockResolvedValue(true);
    renderStage(state, submit);
    const field = screen.getByRole('textbox');
    await user.click(screen.getByRole('button', { name: '继续编辑' }));
    expect(submit).toHaveBeenCalledWith(
      '继续编辑',
      expect.objectContaining({ type: 'pictionary.task.ready', ready: false }),
      expect.objectContaining({ controlledSeat: null }),
    );
    expect(field).toHaveAttribute('readonly');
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

  it('gives a spectator its own card without the keep-online reminder', () => {
    renderStage(
      playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }),
      vi.fn<Submit>(),
      { effectiveSeat: null },
    );
    const card = screen.getByTestId(TESTIDS.pictionaryWaitingCard);
    expect(card).toHaveTextContent('正在旁观接龙');
    expect(card).not.toHaveTextContent(ROOM_KEEP_ONLINE_TEXT);
  });
});
