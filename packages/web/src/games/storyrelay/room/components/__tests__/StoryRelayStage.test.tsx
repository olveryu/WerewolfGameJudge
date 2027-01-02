/**
 * The Story Relay stage renders the viewer's task only: the passage number, the readiness roster
 * and the countdown live in the room information bar, and bot takeover lives in the room menu.
 * The previous passage opens by default and collapses to its last lines; the editor fills the
 * rest with its count inside; the dock is the full-width ready button.
 */

import {
  getStoryRelayTaskForSeat,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ROOM_KEEP_ONLINE_TEXT } from '@/features/room/components/RoomWaitingCard';
import { storage } from '@/platform/storage/localStorage';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import {
  driveStoryRelayTestSeatCommand,
  playStoryRelayTestRound,
} from '@/test-utils/storyrelayState';
import { TESTIDS } from '@/testids';

import { StoryRelayStage } from '../StoryRelayStage';
import { createStoryRelayDriver, testStageSubmit } from './storyRelayStageFixtures';

beforeEach(() => {
  for (const key of storage.keys('stage-work:')) storage.remove(key);
});
function renderStage(state: StoryRelayState, effectiveSeat: number | null = 0) {
  const userId = effectiveSeat === null ? 'observer' : state.hostUserId;
  const submit = testStageSubmit();
  render(
    <StoryRelayStage
      roomId="test-room"
      state={state}
      effectiveSeat={effectiveSeat}
      controlledSeat={null}
      userId={userId}
      isHost={userId === state.hostUserId}
      remainingSeconds={80}
      isOverdue={false}
      submit={submit}
      openReview={vi.fn()}
    />,
    { wrapper: keyGroupWrapper() },
  );
  return { submit };
}

function previousPassageOf(state: StoryRelayState): string {
  const previous = getStoryRelayTaskForSeat(state, 0)?.previousEntry;
  if (previous?.kind !== 'text') throw new Error('Seat 0 should continue a handed-in passage');
  return previous.text;
}

describe('StoryRelayStage', () => {
  it.each(['natural', 'finalizing'])(
    'sends only the last valid pair after switching prompts, refresh and deletion (%s)',
    async (path) => {
      const driver = createStoryRelayDriver({ wordSource: 'normal', stageLimitSeconds: 30 });
      driver.beginWithHumans();
      driver.deal();
      renderStage(driver.read());
      const edit = (value: string) =>
        fireEvent.change(screen.getByRole('textbox'), { target: { value } });
      fireEvent.click(screen.getByRole('radio', { name: '题词1' }));
      edit('旧题词1');
      fireEvent.click(screen.getByRole('radio', { name: '题词2' }));
      expect(screen.getByText(/最后合规稿/)).toHaveTextContent('题词1');
      cleanup();
      if (path === 'finalizing') {
        const { roundId } = driver.read();
        if (!roundId) throw new Error('Missing round');
        for (let seat = 0; seat < 4; seat++)
          driver.asSeat(
            { type: 'storyrelay.task.ready', roundId, stepIndex: 0, ready: true },
            seat,
          );
      }
      renderStage(driver.read());
      expect(screen.getByRole('textbox')).toHaveValue('旧题词1');
      expect(screen.getByRole('radio', { checked: true })).toHaveTextContent('题词2');
      edit('新的题词2');
      expect(screen.queryByText(/最后合规稿/)).toBeNull();
      edit('');
      expect(screen.getByText(/最后合规稿/)).toHaveTextContent('题词2');
      cleanup();
      driver.expire();
      const { submit } = renderStage(driver.read());
      await waitFor(() =>
        expect(submit).toHaveBeenCalledWith(
          '收取故事',
          expect.objectContaining({
            type: 'storyrelay.text.submit',
            prompt: '题词2',
            text: '新的题词2',
          }),
          expect.anything(),
        ),
      );
      expect(submit).toHaveBeenCalledTimes(1);
    },
  );
  it('never submits an empty or invalid bank opening without a valid pair', async () => {
    const driver = createStoryRelayDriver({ wordSource: 'normal', stageLimitSeconds: 30 });
    driver.beginWithHumans();
    driver.deal();
    renderStage(driver.read());
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '没有匹配' } });
    cleanup();
    driver.expire();
    const { submit } = renderStage(driver.read());
    expect(await screen.findByText(/没有完整包含/)).toBeVisible();
    expect(screen.queryByText('重新上传')).toBeNull();
    expect(submit).not.toHaveBeenCalled();
  });
  it('waits for the deal before opening the editor', () => {
    const driver = createStoryRelayDriver({ wordSource: 'normal' });
    driver.beginWithHumans();
    renderStage(driver.read());
    expect(screen.getByText('正在抽题')).toBeVisible();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('requires an opening to contain the selected prompt before submitting', async () => {
    const user = userEvent.setup();
    const driver = createStoryRelayDriver({ wordSource: 'absurd' });
    driver.beginWithHumans();
    driver.deal();
    const { submit } = renderStage(driver.read());
    const button = screen.getByRole('button', { name: '完成编辑' });
    await user.click(button);
    expect(submit).not.toHaveBeenCalled();
    await user.click(screen.getByRole('radio', { name: '题词1' }));
    const text = '从前有个题词2走了过来。';
    await user.type(screen.getByRole('textbox'), text);
    await user.click(button);
    expect(submit).not.toHaveBeenCalled();
    await user.click(screen.getByRole('radio', { name: '题词2' }));
    await user.click(button);
    expect(submit).toHaveBeenCalledWith(
      '完成编辑',
      expect.objectContaining({ type: 'storyrelay.task.ready', ready: true }),
      expect.objectContaining({ controlledSeat: null }),
    );
  });

  it('limits pasted text to 50 whole graphemes', async () => {
    const user = userEvent.setup();
    renderStage(playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }));
    const editor = screen.getByRole('textbox');
    await user.click(editor);
    await user.paste('👩‍🚀'.repeat(51));
    expect(editor).toHaveValue('👩‍🚀'.repeat(50));
    expect(editor).toHaveAccessibleDescription('50 / 50');
  });

  it('heads the task with its step title, without a step label, a countdown or a takeover button', () => {
    renderStage(playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } }));
    expect(screen.getByRole('heading', { name: '故事续写' })).toBeInTheDocument();
    expect(screen.queryByText(/\d+:\d{2}/)).not.toBeInTheDocument();
    expect(screen.queryByText(/第 ?\d+ ?\/ ?\d+ ?[段棒]/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /机器人接管/ })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '故事续写' })).toHaveAccessibleDescription('0 / 50');
    expect(screen.getByRole('button', { name: '完成编辑' })).toBeEnabled();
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

  it('submits the passage from the dock', async () => {
    const user = userEvent.setup();
    const { submit } = renderStage(
      playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }),
    );
    await user.type(screen.getByRole('textbox', { name: '故事开头' }), '从前有座山');
    expect(screen.getByRole('textbox', { name: '故事开头' })).toHaveAccessibleDescription('5 / 50');
    await user.click(screen.getByRole('button', { name: '完成编辑' }));
    expect(submit).toHaveBeenCalledWith(
      '完成编辑',
      expect.objectContaining({ type: 'storyrelay.task.ready', ready: true }),
      { actionKey: 'storyrelay-task-ready', controlledSeat: null },
    );
  });

  it('gives a spectator its own card without the keep-online reminder', () => {
    renderStage(playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } }), null);
    const card = screen.getByTestId(TESTIDS.storyRelayWaitingCard);
    expect(card).toHaveTextContent('旁观中');
    expect(card).toHaveTextContent('等待故事揭晓');
    expect(card).not.toHaveTextContent(ROOM_KEEP_ONLINE_TEXT);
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

  it('does not unlock when the room rejects a withdrawal', async () => {
    const user = userEvent.setup();
    const initial = playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
    const { submit } = renderStage(
      driveStoryRelayTestSeatCommand(initial, 0, { type: 'storyrelay.task.ready', ready: true }, 1),
    );
    submit.mockResolvedValue(false);
    const editor = screen.getByRole('textbox');
    await user.click(screen.getByRole('button', { name: '继续编辑' }));
    expect(submit.mock.calls[0]?.[1]).toMatchObject({
      type: 'storyrelay.task.ready',
      ready: false,
    });
    expect(editor).toHaveAttribute('readonly');
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
