/**
 * createStoryRelayStageHud: the information bar for answering and transition, built
 * from real engine states — the passage chip, the readiness / collection roster and the phase
 * countdown.
 */

import {
  getStoryRelayTaskForSeat,
  storyRelayEngine,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';

import {
  buildStoryRelayTestState,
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
      type: 'storyrelay.text.submit',
      roundId: task.roundId,
      stepIndex: task.stepIndex,
      chainId: task.chainId,
      text: '第一棒',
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
  it('shows the leg clock separately even with fewer than five seconds to submit', () => {
    const state = playStoryRelayTestRound({
      stageLimitSeconds: 30,
      stopAt: { stepIndex: 0, phase: 'answering' },
    });
    expect(hud(markHostReady(state), 2)).toMatchObject({
      roster: { chipLabel: '已交 1/4', settlementSeconds: null },
      timer: { label: '本棒', remainingSeconds: 2, totalSeconds: 30 },
    });
  });

  it('is null outside the relay steps', () => {
    expect(hud(buildStoryRelayTestState(), null)).toBeNull();
    expect(
      hud(playStoryRelayTestRound({ stopAt: { stepIndex: STEP_COUNT - 1, phase: 'gallery' } }), 5),
    ).toBeNull();
    expect(hud(playStoryRelayTestRound(), null)).toBeNull();
  });

  it('shows the passage, the submission roster without a writing countdown', () => {
    const state = playStoryRelayTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } });
    expect(hud(state, null)).toEqual({
      chips: [
        {
          key: 'step',
          label: `第 2/${STEP_COUNT} 棒`,
          detail: null,
          tone: 'neutral',
          progress: { current: 2, total: STEP_COUNT },
        },
      ],
      roster: {
        chipLabel: '已交 0/4',
        settlementSeconds: null,
        title: '提交情况',
        sections: {
          kind: 'progress',
          groupTitles: { acting: '写作中', pending: '还在写', done: '已提交' },
          actingSeat: null,
        },
        pendingLabel: '写作中',
      },
      timer: null,
      secondaryChips: [],
    });
  });

  it('counts a seat that marked its passage ready', () => {
    const state = markHostReady(
      playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }),
    );
    expect(hud(state, null)?.roster?.chipLabel).toBe('已交 1/4');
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
    expect(answering.getSeat(0).statusBadge).toEqual({ label: '已提交', tone: 'success' });
    expect(answering.getSeat(1).statusBadge).toEqual({ label: '写作中', tone: 'muted' });
  });

  it('counts down the handoff without a roster', () => {
    const state = playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'transition' } });
    expect(hud(state, 2)).toEqual({
      chips: [
        {
          key: 'step',
          label: `第 1/${STEP_COUNT} 棒`,
          detail: null,
          tone: 'neutral',
          progress: { current: 1, total: STEP_COUNT },
        },
      ],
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
