/**
 * Bot drafts stay independent per seat through the real room stage: taking
 * over another bot (from the room roster sheet, which hands the stage a new
 * controlled seat) remounts the task editor (StoryRelayStage keys it by
 * authorSeat), and each seat reads/writes only its own entry in the shared
 * inputs map.
 */

import {
  getStoryRelayTaskForSeat,
  type StoryRelayCommand,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';
import { fireEvent, render, screen } from '@testing-library/react';

import { KeyGroupProvider } from '@/components/keyGroup';
import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight } from '@/components/keyPress';
import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { keyGroupWrapper, testKeyGroup } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';

import { StoryRelayStage } from '../StoryRelayStage';
import { StoryRelayTaskEditor } from '../StoryRelayTaskEditor';
import { createStoryRelayDriver, testStageSubmit } from './storyRelayStageFixtures';

const editor = () => screen.getByTestId('storyrelay-editor');

describe('StoryRelayStage bot drafts', () => {
  it('keeps each taken-over bot seat on its own draft', () => {
    const driver = createStoryRelayDriver({ wordSource: 'normal' });
    driver.asSeat({ type: 'room.seat.fillBots' }, 0);
    driver.asSeat({ type: 'storyrelay.game.begin' }, 0);
    driver.deal();
    const state = driver.read();
    const submit = testStageSubmit();
    const stageElement = (controlledSeat: number) => (
      <StoryRelayStage
        state={state}
        effectiveSeat={controlledSeat}
        controlledSeat={controlledSeat}
        userId="host"
        isHost
        remainingSeconds={null}
        isOverdue={false}
        submit={submit}
        openReview={vi.fn()}
      />
    );
    const view = render(stageElement(0), { wrapper: keyGroupWrapper() });
    fireEvent.click(screen.getByRole('radio', { name: '题词1' }));
    fireEvent.change(editor(), { target: { value: '机器人0的题词1' } });

    // Take over bot seat 1: the stage remounts the editor keyed by the new
    // authorSeat, so seat 0's manuscript must not leak into seat 1's editor.
    view.rerender(stageElement(1));
    expect(editor()).toHaveValue('');
    expect(screen.queryByRole('radio', { name: '题词1' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: '题词4' }));
    fireEvent.change(editor(), { target: { value: '机器人1的题词4' } });

    // Take over seat 0 again: its own draft is restored, not seat 1's.
    view.rerender(stageElement(0));
    expect(editor()).toHaveValue('机器人0的题词1');
    expect(screen.getByRole('radio', { checked: true })).toHaveTextContent('题词1');
    fireEvent.click(screen.getByTestId(TESTIDS.storyRelayReady));
    expect(submit).toHaveBeenCalledWith(
      '完成编辑',
      expect.objectContaining({
        type: 'storyrelay.text.submit',
        text: '机器人0的题词1',
        prompt: '题词1',
      }),
      expect.objectContaining({ controlledSeat: 0 }),
    );
  });
});

/** Plays a 4-seat human round through the real engine to the answering phase of `targetStep`. */
function answeringStateAtStep(targetStep: number): StoryRelayState {
  const driver = createStoryRelayDriver({});
  driver.beginWithHumans();
  for (let stepIndex = 0; stepIndex < targetStep; stepIndex += 1) driver.playStep(stepIndex);
  const state = driver.read();
  if (state.phase !== 'answering' || state.stepIndex !== targetStep) {
    throw new Error(
      `expected answering step ${targetStep}, got ${state.phase} step ${state.stepIndex}`,
    );
  }
  return state;
}

describe('StoryRelayTaskEditor final step', () => {
  it.each([
    [0, '故事从这里开始', '故事开头'],
    [2, '写下接下来的故事', '故事续写'],
    [3, '写下故事的结局', '故事结局'],
  ])('at step %s shows placeholder %s and label %s', (stepIndex, placeholder, label) => {
    const state = answeringStateAtStep(stepIndex);
    const task = getStoryRelayTaskForSeat(state, 0);
    if (task === null) throw new Error('seat 0 has no task');
    render(
      <StoryRelayTaskEditor
        state={state}
        task={task}
        inputs={new Map()}
        controlledSeat={null}
        submit={vi.fn(async () => true)}
        remainingSeconds={null}
      />,
      { wrapper: keyGroupWrapper() },
    );
    expect(editor()).toHaveAttribute('placeholder', placeholder);
    expect(editor()).toHaveAccessibleName(label);
    expect(screen.getByRole('heading', { name: label })).toBeInTheDocument();
    expect(screen.queryByText('这是最后一棒，请为故事写一个结尾。') !== null).toBe(stepIndex === 3);
  });
});

describe('StoryRelayTaskEditor ready line', () => {
  it('shows the ready line once the seat is ready', () => {
    const answering = answeringStateAtStep(0);
    const state = { ...answering, readySeats: [0] };
    const task = getStoryRelayTaskForSeat(state, 0);
    if (task === null) throw new Error('seat 0 has no task');
    render(
      <StoryRelayTaskEditor
        state={state}
        task={task}
        inputs={new Map()}
        controlledSeat={null}
        submit={vi.fn(async () => true)}
        remainingSeconds={null}
      />,
      { wrapper: keyGroupWrapper() },
    );
    expect(screen.getByRole('button', { name: '继续编辑' })).toBeEnabled();
  });

  it('fails fast outside the writing phase', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const answering = answeringStateAtStep(0);
    const task = getStoryRelayTaskForSeat(answering, 0);
    if (task === null) throw new Error('seat 0 has no task');
    expect(() =>
      render(
        <StoryRelayTaskEditor
          state={{ ...answering, phase: 'transition' }}
          task={task}
          inputs={new Map()}
          controlledSeat={null}
          submit={vi.fn(async () => true)}
          remainingSeconds={null}
        />,
        { wrapper: keyGroupWrapper() },
      ),
    ).toThrow(/FAIL-FAST/);
  });
});

describe('StoryRelayTaskEditor ready key', () => {
  it('submits with its own action key and stays busy, not disabled, while that command runs', () => {
    const state = answeringStateAtStep(0);
    const task = getStoryRelayTaskForSeat(state, 0);
    if (task === null) throw new Error('seat 0 has no task');
    const submit = vi.fn<ReadyRoomSession<StoryRelayState, StoryRelayCommand>['submit']>(
      async () => true,
    );
    // The room's group, at the flight the room is in.
    const element = (flight: KeyGroupFlight) => (
      <KeyGroupProvider group={testKeyGroup(flight)}>
        <StoryRelayTaskEditor
          state={state}
          task={task}
          inputs={new Map()}
          controlledSeat={null}
          submit={submit}
          remainingSeconds={null}
        />
      </KeyGroupProvider>
    );
    const view = render(element(IDLE_KEY_GROUP_FLIGHT));
    fireEvent.click(screen.getByTestId(TESTIDS.storyRelayReady));
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0]?.[1].type).toBe('storyrelay.task.empty.submit');
    expect(submit.mock.calls[0]?.[2]?.actionKey).toBe('storyrelay-task-ready');
    view.rerender(element({ inFlight: true, pendingKey: 'storyrelay-task-ready' }));
    const ready = screen.getByTestId(TESTIDS.storyRelayReady);
    expect(ready).toHaveAttribute('aria-busy', 'true');
    expect(ready).toHaveAttribute('aria-disabled', 'true');
    expect(ready).not.toBeDisabled();
    fireEvent.click(ready);
    expect(submit).toHaveBeenCalledTimes(1);
    view.rerender(element({ inFlight: true, pendingKey: null }));
    expect(screen.getByTestId(TESTIDS.storyRelayReady)).toBeDisabled();
  });
});
