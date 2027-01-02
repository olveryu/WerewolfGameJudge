/**
 * createPictionaryStageHud: the information bar for answering and transition, built
 * from real engine states — the relay step chip, the submission roster and the phase countdown.
 */

import {
  createPictionaryCommand,
  getPictionaryRelayStepCount,
  pictionaryEngine,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import {
  buildPictionaryTestState,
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
    createPictionaryCommand(
      state,
      {
        type: 'pictionary.task.ready',
        roundId: state.roundId!,
        stepIndex: state.stepIndex,
        ready: true,
      },
      0,
    ),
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
  title: '准备情况',
  sections: {
    kind: 'progress',
    groupTitles: { acting: '作答中', pending: '还没准备', done: '已准备' },
    actingSeat: null,
  },
  pendingLabel: '作答中',
} as const;

describe('createPictionaryStageHud', () => {
  it('keeps hand-in progress alongside the leg clock until everyone submits', () => {
    const opening = playPictionaryTestRound({
      stageLimitSeconds: 60,
      stopAt: { stepIndex: 0, phase: 'answering' },
    });
    expect(hud(markHostReady(opening), 42)).toMatchObject({
      roster: { chipLabel: '已准备 1/4', settlementSeconds: null },
      timer: { label: '本棒', remainingSeconds: 42, totalSeconds: 60 },
    });
    const complete = playPictionaryTestRound({
      stageLimitSeconds: 60,
      stopAt: { stepIndex: 0, phase: 'collecting' },
    });
    expect(hud(complete, null)).toMatchObject({
      roster: { chipLabel: '收稿中', settlementSeconds: null },
      timer: null,
    });
  });

  it('is null outside the relay steps', () => {
    expect(hud(buildPictionaryTestState(), null)).toBeNull();
    expect(
      hud(playPictionaryTestRound({ stopAt: { stepIndex: STEP_COUNT - 1, phase: 'gallery' } }), 20),
    ).toBeNull();
    expect(hud(playPictionaryTestRound(), null)).toBeNull();
  });

  it('shows the step, the submission roster without a prompt countdown on the opening step', () => {
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
    expect(hud(state, null)).toEqual({
      chips: [
        {
          key: 'step',
          label: `第 1/${STEP_COUNT} 棒`,
          detail: null,
          tone: 'neutral',
          progress: { current: 1, total: STEP_COUNT },
        },
      ],
      roster: { ...SUBMISSION_ROSTER, chipLabel: '已准备 0/4', settlementSeconds: null },
      timer: null,
      secondaryChips: [],
    });
  });

  it('counts a seat that marked its task done', () => {
    const state = markHostReady(
      playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }),
    );
    expect(hud(state, null)?.roster?.chipLabel).toBe('已准备 1/4');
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
    expect(seats.getSeat(0).statusBadge).toEqual({ label: '已准备', tone: 'success' });
    expect(seats.getSeat(1).statusBadge).toEqual({ label: '作答中', tone: 'muted' });
  });

  it('counts down the handoff without a roster', () => {
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'transition' } });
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
    const state = playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'transition' } });
    const instant: PictionaryState = {
      ...state,
      config: { ...state.config, transitionDurationSeconds: 0 },
    };
    expect(hud(instant, 0)?.timer).toBeNull();
  });
});
