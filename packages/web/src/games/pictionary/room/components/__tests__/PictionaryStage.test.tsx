/**
 * The Pictionary stage renders the viewer's task only: the step, the roster and the countdown
 * live in the room information bar. The text task keeps a one-line answer form in its footer
 * (Enter submits); the drawing task shows the text to draw as one compact card over the canvas.
 */

import {
  getPictionaryTaskForSeat,
  type PictionaryPublicCommand,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ROOM_KEEP_ONLINE_TEXT } from '@/features/room/components/RoomWaitingCard';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import { pictionaryTestText, playPictionaryTestRound } from '@/test-utils/pictionaryState';
import { rejectedRoomCommand, successfulRoomCommand } from '@/test-utils/roomCommand';
import { TESTIDS } from '@/testids';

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
  const session = createFakeRoomLink<PictionaryState, PictionaryPublicCommand>(
    readyLinkSnapshot(
      testIdentity('pictionary', { hostUserId: state.hostUserId, roomCode: state.roomCode }),
      createRoomSnapshot(state, 1),
    ),
    async () => (isRejected ? rejectedRoomCommand('拒绝') : successfulRoomCommand(state)),
  );
  return render(
    <PictionaryStage
      state={state}
      effectiveSeat={effectiveSeat}
      controlledSeat={null}
      userId="host-1"
      isHost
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
