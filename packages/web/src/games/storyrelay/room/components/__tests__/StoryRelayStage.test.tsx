/**
 * The Story Relay stage renders the viewer's task only: the passage number, the readiness roster
 * and the countdown live in the room information bar, and bot takeover lives in its roster sheet.
 * The previous passage opens by default and collapses to its last lines; the editor fills the
 * rest with its count inside; the dock is the full-width ready button.
 */

import {
  getStoryRelayTaskForSeat,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ROOM_KEEP_ONLINE_TEXT } from '@/features/room/components/RoomWaitingCard';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import {
  driveStoryRelayTestSeatCommand,
  playStoryRelayTestRound,
} from '@/test-utils/storyrelayState';
import { TESTIDS } from '@/testids';

import { StoryRelayStage } from '../StoryRelayStage';
import { createStoryRelayDriver, testStageSubmit } from './storyRelayStageFixtures';

function renderStage(state: StoryRelayState, effectiveSeat: number | null = 0) {
  const userId = effectiveSeat === null ? 'observer' : state.hostUserId;
  const submit = testStageSubmit();
  render(
    <StoryRelayStage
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
      expect.objectContaining({ type: 'storyrelay.text.submit', prompt: '题词2', text }),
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
      expect.objectContaining({ type: 'storyrelay.text.submit', text: '从前有座山' }),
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

  it('keeps a rejected replacement editable and never sends a withdrawal', async () => {
    const user = userEvent.setup();
    const initial = playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
    const { submit } = renderStage(
      driveStoryRelayTestSeatCommand(
        initial,
        0,
        { type: 'storyrelay.text.submit', text: '已确认' },
        1,
      ),
    );
    submit.mockResolvedValue(false);
    const editor = screen.getByRole('textbox');
    expect(editor).toHaveValue('已确认');
    await user.click(screen.getByRole('button', { name: '继续编辑' }));
    expect(submit).not.toHaveBeenCalled();
    await user.type(editor, '修改');
    await user.click(screen.getByRole('button', { name: '完成编辑' }));
    expect(editor).toHaveValue('已确认修改');
    expect(editor).not.toHaveAttribute('readonly');
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
