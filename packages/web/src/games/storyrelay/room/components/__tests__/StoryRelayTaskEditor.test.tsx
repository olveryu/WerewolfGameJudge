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
import {
  botAnsweringState,
  createStoryRelayDriver,
  testStageSession,
} from './storyRelayStageFixtures';

const editor = () => screen.getByTestId('storyrelay-editor');

describe('StoryRelayStage bot drafts', () => {
  it('keeps each taken-over bot seat on its own draft', () => {
    const state = botAnsweringState();
    const { session, submit } = testStageSession(state);
    const stageElement = (controlledSeat: number) => (
      <StoryRelayStage
        state={state}
        effectiveSeat={controlledSeat}
        controlledSeat={controlledSeat}
        userId="host"
        isHost
        remainingSeconds={null}
        isOverdue={false}
        session={session}
        submit={submit}
        openReview={vi.fn()}
      />
    );
    const view = render(stageElement(0), { wrapper: keyGroupWrapper() });
    fireEvent.change(editor(), { target: { value: '机器人0的独立稿件' } });

    // Take over bot seat 1: the stage remounts the editor keyed by the new
    // authorSeat, so seat 0's manuscript must not leak into seat 1's editor.
    view.rerender(stageElement(1));
    expect(editor()).toHaveValue('');
    fireEvent.change(editor(), { target: { value: '机器人1的独立稿件' } });

    // Take over seat 0 again: its own draft is restored, not seat 1's.
    view.rerender(stageElement(0));
    expect(editor()).toHaveValue('机器人0的独立稿件');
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
        isExpired={false}
      />,
      { wrapper: keyGroupWrapper() },
    );
    expect(editor()).toHaveAttribute('placeholder', placeholder);
    expect(editor()).toHaveAccessibleName(label);
    expect(screen.getByRole('heading', { name: label })).toBeInTheDocument();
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
        isExpired={false}
      />,
      { wrapper: keyGroupWrapper() },
    );
    expect(screen.getByTestId(TESTIDS.storyRelayReadyStatus)).toHaveTextContent(
      '已准备，等其他人写完',
    );
  });

  it('fails fast outside the writing phase', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const answering = answeringStateAtStep(0);
    const task = getStoryRelayTaskForSeat(answering, 0);
    if (task === null) throw new Error('seat 0 has no task');
    expect(() =>
      render(
        <StoryRelayTaskEditor
          state={{ ...answering, phase: 'settling' }}
          task={task}
          inputs={new Map()}
          controlledSeat={null}
          submit={vi.fn(async () => true)}
          isExpired={false}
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
          isExpired={false}
        />
      </KeyGroupProvider>
    );
    const view = render(element(IDLE_KEY_GROUP_FLIGHT));
    fireEvent.click(screen.getByTestId(TESTIDS.storyRelayReady));
    expect(submit).toHaveBeenCalledTimes(1);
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

/**
 * Every human seat at step 0 marks ready through the real engine at 1000 ms: answering stays
 * open and the shared 5 s countdown is armed (deadline 6000 ms).
 */
function armedAnsweringState(): StoryRelayState {
  const driver = createStoryRelayDriver({});
  driver.beginWithHumans();
  for (let seat = 0; seat < 4; seat += 1) {
    const task = getStoryRelayTaskForSeat(driver.read(), seat);
    if (task === null) throw new Error(`seat ${seat} has no task`);
    driver.asSeat(
      {
        type: 'storyrelay.task.ready.set',
        roundId: task.roundId,
        stepIndex: task.stepIndex,
        chainId: task.chainId,
        isReady: true,
      },
      seat,
    );
  }
  const state = driver.read();
  if (state.phase !== 'answering' || state.deadlineAt === null) {
    throw new Error(`expected the armed answering, got ${state.phase} ${state.deadlineAt}`);
  }
  return state;
}

describe('StoryRelayTaskEditor settle countdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderEditor(state: StoryRelayState, isExpired = false) {
    const task = getStoryRelayTaskForSeat(state, 0);
    if (task === null) throw new Error('seat 0 has no task');
    const submit = vi.fn<ReadyRoomSession<StoryRelayState, StoryRelayCommand>['submit']>(
      async () => true,
    );
    render(
      <StoryRelayTaskEditor
        state={state}
        task={task}
        inputs={new Map()}
        controlledSeat={null}
        submit={submit}
        isExpired={isExpired}
      />,
      { wrapper: keyGroupWrapper() },
    );
    return submit;
  }

  it('writes untimed: no countdown before every seat is ready', () => {
    const state = answeringStateAtStep(0);
    expect(state.deadlineAt).toBeNull();
    renderEditor(state);
    expect(screen.queryByTestId(TESTIDS.roomReadySettleCountdown)).toBeNull();
    expect(screen.getByTestId(TESTIDS.storyRelayReady)).toHaveTextContent('准备好了');
  });

  it('shows the shared countdown beside the key once everyone is ready', () => {
    renderEditor(armedAnsweringState());
    expect(screen.getByTestId(TESTIDS.roomReadySettleCountdown).textContent).toBe(
      '已全部完成，5 秒后交稿',
    );
    expect(screen.queryByTestId(TESTIDS.storyRelayReadyStatus)).toBeNull();
  });

  it('lets a ready seat withdraw during the countdown to keep editing', () => {
    const submit = renderEditor(armedAnsweringState());
    const ready = screen.getByTestId(TESTIDS.storyRelayReady);
    expect(ready).toHaveTextContent('取消准备');
    expect(ready).toBeEnabled();
    fireEvent.click(ready);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0]?.[1]).toMatchObject({
      type: 'storyrelay.task.ready.set',
      isReady: false,
    });
  });

  it('holds the key once the countdown has ended', () => {
    renderEditor(armedAnsweringState(), true);
    expect(screen.getByTestId(TESTIDS.storyRelayReady)).toBeDisabled();
  });
});
