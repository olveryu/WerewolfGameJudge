/**
 * createStoryRelayStageHud: the information bar for answering, settling and transition, built
 * from real engine states — the passage chip, the readiness / collection roster and the handoff
 * countdown. Writing is untimed: the bar shows progress only.
 */

import {
  getStoryRelayTaskForSeat,
  storyRelayEngine,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';

import {
  buildStoryRelayTestState,
  driveStoryRelayTestSeatCommand,
  playStoryRelayTestRound,
  STORY_RELAY_TEST_PLAYER_NAMES,
} from '@/test-utils/storyrelayState';

import { createStoryRelaySeatDataSource } from '../storyRelayRoomAdapter';
import { createStoryRelayStageHud } from '../storyRelayStageHud';

const STEP_COUNT = STORY_RELAY_TEST_PLAYER_NAMES.length;

function hud(state: StoryRelayState, remainingSeconds: number | null) {
  return createStoryRelayStageHud({
    state,
    remainingSeconds,
    seats: createStoryRelaySeatDataSource({
      state,
      revision: 1,
      userId: 'host-1',
      controlledSeat: null,
    }),
  });
}

/** The host (seat 0) marks its passage ready through the real engine. */
function markHostReady(state: StoryRelayState): StoryRelayState {
  const task = getStoryRelayTaskForSeat(state, 0);
  if (task === null) throw new Error('The host has no task');
  const decision = storyRelayEngine.decide(
    state,
    {
      type: 'storyrelay.task.ready.set',
      roundId: task.roundId,
      stepIndex: task.stepIndex,
      chainId: task.chainId,
      isReady: true,
    },
    {
      actor: { kind: 'user', userId: 'host-1' },
      controlledSeat: null,
      nowMs: 1,
      commandId: 'ready',
      randomSeed: 'ready',
    },
  );
  if (decision.kind === 'reject') throw new Error(decision.reason);
  return storyRelayEngine.normalize(decision.events.reduce(storyRelayEngine.evolve, state));
}

describe('createStoryRelayStageHud', () => {
  it('is null outside the relay steps', () => {
    expect(hud(buildStoryRelayTestState(), null)).toBeNull();
    expect(
      hud(playStoryRelayTestRound({ stopAt: { stepIndex: STEP_COUNT - 1, phase: 'gallery' } }), 5),
    ).toBeNull();
    expect(hud(playStoryRelayTestRound(), null)).toBeNull();
  });

  it('shows the passage and the readiness roster, without a timer, while writing', () => {
    const state = playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } });
    expect(state.deadlineAt).toBeNull();
    expect(hud(state, null)).toEqual({
      chips: [{ key: 'step', label: `第 2/${STEP_COUNT} 棒`, detail: null, tone: 'neutral' }],
      roster: {
        chipLabel: '准备 0/4',
        title: '准备情况',
        sections: {
          kind: 'progress',
          groupTitles: { acting: '写作中', pending: '还在写', done: '已准备' },
          actingSeat: null,
        },
        pendingLabel: '写作中',
        isUrgent: false,
      },
      timer: null,
      secondaryChips: [],
    });
  });

  it('counts a seat that marked its passage ready', () => {
    const state = markHostReady(
      playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }),
    );
    expect(hud(state, null)?.roster?.chipLabel).toBe('准备 1/4');
  });

  it('badges ready seats success and still-writing or uncollected seats muted', () => {
    const seats = (state: StoryRelayState) =>
      createStoryRelaySeatDataSource({
        state,
        revision: 1,
        userId: 'host-1',
        controlledSeat: null,
      });
    const answering = seats(
      markHostReady(playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } })),
    );
    expect(answering.getSeat(0).statusBadge).toEqual({ label: '已准备', tone: 'success' });
    expect(answering.getSeat(1).statusBadge).toEqual({ label: '写作中', tone: 'muted' });
    const settling = seats(
      playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'settling' } }),
    );
    expect(settling.getSeat(0).statusBadge).toEqual({ label: '待收稿', tone: 'muted' });
  });

  it('keeps the bar to progress while the settle countdown runs: the countdown sits by the key', () => {
    let state = playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
    for (let seat = 0; seat < STEP_COUNT; seat += 1) {
      state = driveStoryRelayTestSeatCommand(
        state,
        seat,
        { type: 'storyrelay.task.ready.set', isReady: true },
        10,
      );
    }
    expect(state.phase).toBe('answering');
    expect(state.deadlineAt).toBe(5_010);
    const armed = hud(state, 5);
    expect(armed?.timer).toBeNull();
    expect(armed?.roster?.chipLabel).toBe('准备 4/4');
  });

  it('switches to the collection roster while settling, with no countdown', () => {
    const state = playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'settling' } });
    expect(hud(state, null)).toEqual({
      chips: [{ key: 'step', label: `第 1/${STEP_COUNT} 棒`, detail: null, tone: 'neutral' }],
      roster: {
        chipLabel: '收稿 0/4',
        title: '收稿情况',
        sections: {
          kind: 'progress',
          groupTitles: { acting: '待收稿', pending: '待收稿', done: '已收稿' },
          actingSeat: null,
        },
        pendingLabel: '待收稿',
        isUrgent: false,
      },
      timer: null,
      secondaryChips: [],
    });
  });

  it('counts down the handoff without a roster', () => {
    const state = playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'transition' } });
    expect(hud(state, 2)).toEqual({
      chips: [{ key: 'step', label: `第 1/${STEP_COUNT} 棒`, detail: null, tone: 'neutral' }],
      roster: null,
      timer: { label: '换棒', remainingSeconds: 2, totalSeconds: 3 },
      secondaryChips: [],
    });
    expect(() => hud(state, null)).toThrow(/no remaining seconds/);
  });

  it('drops the countdown for a zero-second handoff', () => {
    const state = playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'transition' } });
    const instant: StoryRelayState = {
      ...state,
      config: { ...state.config, transitionDurationSeconds: 0 },
    };
    expect(hud(instant, 0)?.timer).toBeNull();
  });
});
