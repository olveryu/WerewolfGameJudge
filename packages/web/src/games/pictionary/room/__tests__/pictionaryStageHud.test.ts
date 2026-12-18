/**
 * createPictionaryStageHud: the information bar for answering, transition and settling, built
 * from real engine states — the relay step chip, the submission roster and the handoff countdown.
 * Answering is untimed: the bar shows progress only.
 */

import {
  createPictionaryCommand,
  getPictionaryRelayStepCount,
  pictionaryEngine,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import {
  buildPictionaryTestState,
  drivePictionaryTestCommand,
  PICTIONARY_TEST_PLAYER_NAMES,
  playPictionaryTestRound,
} from '@/test-utils/pictionaryState';

import { createPictionarySeatDataSource } from '../pictionaryRoomAdapter';
import { createPictionaryStageHud } from '../pictionaryStageHud';

const STEP_COUNT = getPictionaryRelayStepCount(PICTIONARY_TEST_PLAYER_NAMES.length);

function hud(state: PictionaryState, remainingSeconds: number | null) {
  return createPictionaryStageHud({
    state,
    remainingSeconds,
    seats: createPictionarySeatDataSource({
      state,
      revision: 1,
      myUserId: 'host-1',
      controlledSeat: null,
    }),
  });
}

/** The host (seat 0) marks its task done through the real engine. */
function markHostReady(state: PictionaryState): PictionaryState {
  const decision = pictionaryEngine.decide(
    state,
    createPictionaryCommand(state, { type: 'pictionary.task.ready.set', isReady: true }, 0),
    {
      actor: { kind: 'user', userId: 'host-1' },
      controlledSeat: null,
      nowMs: 1,
      commandId: 'ready',
      randomSeed: 'ready',
    },
  );
  if (decision.kind === 'reject') throw new Error(decision.reason);
  return pictionaryEngine.normalize(decision.events.reduce(pictionaryEngine.evolve, state));
}

const SUBMISSION_ROSTER = {
  title: '提交情况',
  sections: {
    kind: 'progress',
    groupTitles: { acting: '作答中', pending: '还没交', done: '已交' },
    actingSeat: null,
  },
  pendingLabel: '作答中',
  isUrgent: false,
} as const;

describe('createPictionaryStageHud', () => {
  it('is null outside the relay steps', () => {
    expect(hud(buildPictionaryTestState(), null)).toBeNull();
    expect(
      hud(playPictionaryTestRound({ stopAt: { stepIndex: STEP_COUNT - 1, phase: 'gallery' } }), 20),
    ).toBeNull();
    expect(hud(playPictionaryTestRound(), null)).toBeNull();
  });

  it('shows the step and the submission roster, without a timer, on the untimed opening step', () => {
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
    expect(state.deadlineAt).toBeNull();
    expect(hud(state, null)).toEqual({
      chips: [{ key: 'step', label: `第 1/${STEP_COUNT} 棒`, detail: null, tone: 'neutral' }],
      roster: { ...SUBMISSION_ROSTER, chipLabel: '已交 0/4' },
      timer: null,
      secondaryChips: [],
    });
  });

  it('counts a seat that marked its task done', () => {
    const state = markHostReady(
      playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }),
    );
    expect(hud(state, null)?.roster?.chipLabel).toBe('已交 1/4');
  });

  it('badges a handed-in seat success and a still-working seat muted', () => {
    const state = markHostReady(
      playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }),
    );
    const seats = createPictionarySeatDataSource({
      state,
      revision: 1,
      myUserId: 'host-1',
      controlledSeat: null,
    });
    expect(seats.getSeat(0).statusBadge).toEqual({ label: '已提交', tone: 'success' });
    expect(seats.getSeat(1).statusBadge).toEqual({ label: '作答中', tone: 'muted' });
  });

  it('shows no timer on any answering step, drawing or guess', () => {
    const drawing = playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } });
    expect(hud(drawing, null)?.timer).toBeNull();
    const guess = playPictionaryTestRound({ stopAt: { stepIndex: 2, phase: 'answering' } });
    expect(hud(guess, null)?.timer).toBeNull();
  });

  it('keeps the bar to progress while the settle countdown runs: the countdown sits by the key', () => {
    let state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
    for (let seat = 0; seat < PICTIONARY_TEST_PLAYER_NAMES.length; seat += 1) {
      state = drivePictionaryTestCommand(
        state,
        { type: 'pictionary.task.ready.set', isReady: true },
        seat,
        10,
      );
    }
    expect(state.phase).toBe('answering');
    expect(state.deadlineAt).toBe(5_010);
    const armed = hud(state, 5);
    expect(armed?.timer).toBeNull();
    expect(armed?.roster?.chipLabel).toBe('已交 4/4');
  });

  it('counts down the handoff without a roster', () => {
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'transition' } });
    expect(hud(state, 4)).toEqual({
      chips: [{ key: 'step', label: `第 1/${STEP_COUNT} 棒`, detail: null, tone: 'neutral' }],
      roster: null,
      timer: { label: '换棒', remainingSeconds: 4, totalSeconds: 5 },
      secondaryChips: [],
    });
    expect(() => hud(state, null)).toThrow(/no remaining seconds/);
  });

  it('drops the countdown for a zero-second handoff', () => {
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'transition' } });
    const instant: PictionaryState = {
      ...state,
      config: { ...state.config, transitionDurationSeconds: 0 },
    };
    expect(hud(instant, 0)?.timer).toBeNull();
  });

  it('keeps the submission roster while collecting, with no countdown', () => {
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'settling' } });
    expect(hud(state, null)).toEqual({
      chips: [{ key: 'step', label: `第 1/${STEP_COUNT} 棒`, detail: null, tone: 'neutral' }],
      roster: { ...SUBMISSION_ROSTER, chipLabel: '已交 0/4' },
      timer: null,
      secondaryChips: [],
    });
  });
});
