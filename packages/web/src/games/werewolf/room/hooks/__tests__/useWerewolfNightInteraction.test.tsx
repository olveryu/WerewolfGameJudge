import {
  type GameState,
  getWerewolfViewModel,
  PRESET_TEMPLATES,
} from '@game-judge/game-engine/games/werewolf/public';
import type { StepPresentation } from '@game-judge/game-engine/platform/steps';
import { renderHook } from '@testing-library/react';

import { testKeyGroup } from '@/test-utils/keyGroup';
import { buildWerewolfTestState } from '@/test-utils/werewolfState';

import { getRolePortrait } from '../../../assets/roleAvatars';
import { createEngineGame } from '../../__tests__/harness/engineGame';
import { useWerewolfNightInteraction } from '../useWerewolfNightInteraction';

const STATE = buildWerewolfTestState();
const STEP: StepPresentation = {
  stepId: 'vote',
  serial: 1,
  title: '投票',
  isActor: true,
  portraitRoleId: 'wolf',
  message: null,
  actions: [],
  pendingResult: null,
  progress: { done: 1, total: 2 },
  deadlineMs: null,
};

function renderNight(step: StepPresentation, isAudioPlaying = false) {
  const viewModel = {
    ...getWerewolfViewModel(STATE, { seat: null, isHost: true }),
    step,
    stepProgressKind: 'vote' as const,
  };
  return renderHook(() =>
    useWerewolfNightInteraction({
      state: STATE,
      viewModel,
      userId: 'user',
      roomId: 'room',
      effectiveSeat: 0,
      controlledSeat: null,
      submit: vi.fn().mockResolvedValue(true),
      narration: { isAudioPlaying, isResumeDue: false },
      isReadingRoomInformation: false,
      commands: testKeyGroup(),
      hasPendingDurable: false,
      nowMs: 10_000,
    }),
  );
}

describe('Werewolf step progress', () => {
  it('shows the confirmed vote count to an actor', () => {
    expect(renderNight(STEP).result.current.actionMessage).toBe('已投 1/2');
  });

  it('keeps the settlement countdown visible while actions are suspended', () => {
    const result = renderNight({ ...STEP, deadlineMs: 14_200 }, true);
    expect(result.result.current.nightStatusLine).toBe('已全部投票，5 秒后结算（可改票或撤回）');
  });

  it('does not disclose vote progress to a non-actor', () => {
    const result = renderNight({ ...STEP, isActor: false, portraitRoleId: null });
    expect(result.result.current.actionMessage).toBeNull();
    expect(result.result.current.nightStatusLine).toBeNull();
  });
});

describe('Werewolf step portrait for the host controlling a seat', () => {
  // The step is projected for one seat only: the controlled seat's view is that seat's view.
  function controlling(state: GameState, seat: number) {
    return renderHook(() =>
      useWerewolfNightInteraction({
        state,
        viewModel: getWerewolfViewModel(state, { seat, isHost: true }),
        userId: 'host-uid',
        roomId: 'room',
        effectiveSeat: seat,
        controlledSeat: seat,
        submit: vi.fn().mockResolvedValue(true),
        narration: { isAudioPlaying: false, isResumeDue: false },
        isReadingRoomInformation: false,
        commands: testKeyGroup(),
        hasPendingDurable: false,
        nowMs: 10_000,
      }),
    );
  }

  function seatOf(state: GameState, role: string): number {
    const player = Object.values(state.players).find((candidate) => candidate?.role === role);
    if (player == null) throw new Error(`[FAIL-FAST] Missing ${role} seat`);
    return player.seat;
  }

  const preset = PRESET_TEMPLATES.find((candidate) => candidate.name === '预女猎白');
  if (preset === undefined) throw new Error('[FAIL-FAST] Missing takeover preset');
  const night = createEngineGame(
    preset.name,
    new Map(preset.roles.map((role, seat) => [seat, role])),
  ).getGameState();

  it('shows the wolves’ attack as the wolf portrait when the controlled seat is a wolf', () => {
    const { result } = controlling(night, seatOf(night, 'wolf'));
    expect(result.current.interaction.heading?.portrait).toEqual(getRolePortrait('wolf'));
  });

  it('shows no portrait when the controlled seat does not act in the step', () => {
    const { result } = controlling(night, seatOf(night, 'seer'));
    expect(result.current.interaction.heading).toMatchObject({ portrait: null });
  });
});
