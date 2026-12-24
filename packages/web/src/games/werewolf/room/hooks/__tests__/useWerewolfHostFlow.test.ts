/**
 * useWerewolfHostFlow — the host commands' durability and audio teardown:
 * - MVP selection is a one-shot per deal and goes out durable;
 * - restart stops narration and retains the unchanged public board after a successful command;
 * - the MVP picker never survives a new deal.
 */
import type { GameState } from '@game-judge/game-engine/games/werewolf/public';
import { projectWerewolfStateForUser } from '@game-judge/game-engine/games/werewolf/public';
import { GameStatus } from '@game-judge/game-engine/games/werewolf/public';
import { act, renderHook } from '@testing-library/react';

import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import type { WerewolfAudioRuntime } from '@/games/werewolf/audio/WerewolfAudioPlayer';
import type { WerewolfSubmit } from '@/games/werewolf/model/WerewolfRoomSession';
import { createBoardNightState } from '@/games/werewolf/room/__tests__/harness/engineNight';
import { createFakeBgm } from '@/test-utils/fakeBgm';
import { buildWerewolfTestState } from '@/test-utils/werewolfState';

import { useWerewolfHostFlow } from '../useWerewolfHostFlow';

function createAudio(): WerewolfAudioRuntime {
  return {
    playEffect: vi.fn(async () => undefined),
    preload: vi.fn(),
    stopNarration: vi.fn(),
    ...createFakeBgm(),
    setBgmVolume: vi.fn(),
    setGameAudioVolume: vi.fn(),
  };
}

function endedState(overrides: Partial<GameState> = {}): GameState {
  return buildWerewolfTestState({
    status: GameStatus.Ended,
    roleRevealRandomNonce: 'nonce-1',
    startingParticipants: [{ userId: 'u1', seat: 0 }],
    players: { 0: { seat: 0, role: 'villager' } },
    roster: { 0: { seat: 0, userId: 'u1', profile: { displayName: '甲' } } },
    ...overrides,
  });
}

function renderFlow(state: GameState) {
  const submit = vi.fn<WerewolfSubmit>(async () => true);
  const audio = createAudio();
  const view = renderHook(
    (props: { state: GameState }) =>
      useWerewolfHostFlow({
        state: projectWerewolfStateForUser(props.state, props.state.hostUserId),
        submit,
        audio,
      }),
    { initialProps: { state } },
  );
  return { ...view, submit, audio };
}

describe('useWerewolfHostFlow', () => {
  beforeEach(() => vi.clearAllMocks());

  it('submits game start without preparing audio in the host command', async () => {
    const { result, submit, audio } = renderFlow(
      buildWerewolfTestState({ status: GameStatus.Assigned, gameSequence: 3 }),
    );
    expect(result.current.hostControlConfirmations.startGame).toEqual({
      title: '开始游戏？',
      body: '请将手机音量调到最大',
    });
    await act(async () => result.current.onHostControl('startGame', HOST_ACTION_KEYS.startGame));
    expect(submit).toHaveBeenCalledWith(
      '开始游戏',
      { type: 'werewolf.game.begin', gameSequence: 3 },
      {
        actionKey: 'start-game',
      },
    );
    expect(audio.preload).not.toHaveBeenCalled();
  });

  it('submits bot acknowledgements for the current night step and game', async () => {
    const state = createBoardNightState(
      ['cupid', 'villager'],
      (candidate) => candidate.nightState?.slice.current?.stepId === 'cupidLoversReveal',
    );
    const current = state.nightState?.slice.current;
    if (current == null) throw new Error('[TEST] expected a group reveal step');
    const { result, submit } = renderFlow({ ...state, gameSequence: 4 });

    await act(async () => result.current.markAllBotsGroupConfirmed('mark-bots-confirmed'));
    expect(submit).toHaveBeenCalledWith(
      '机器人确认',
      {
        type: 'werewolf.step.ackBots',
        gameSequence: 4,
        stepId: current.stepId,
        serial: current.serial,
      },
      { actionKey: 'mark-bots-confirmed' },
    );
  });

  it('offers no packs when six human starters shared the board with bots', () => {
    const { result } = renderFlow(
      endedState({
        templateRoles: Array.from({ length: 8 }, () => 'villager' as const),
        startingParticipants: Array.from({ length: 6 }, (_, seat) => ({
          seat,
          userId: `u${seat}`,
        })),
      }),
    );
    act(() => result.current.openMvpSelection());
    expect(result.current.mvpSelection?.goldenPacks).toBe(0);
  });

  it('submits the MVP pick durable, pinned to the deal nonce, and closes the picker on success', async () => {
    const { result, submit } = renderFlow(endedState());
    act(() => result.current.openMvpSelection());
    const selection = result.current.mvpSelection;
    if (selection === null) throw new Error('[TEST] picker should be open');
    await act(() => selection.selectKey('u1').action());
    expect(submit).toHaveBeenCalledWith(
      '评选 MVP',
      {
        type: 'werewolf.mvp.select',
        selection: { roleRevealRandomNonce: 'nonce-1', mvpUserId: 'u1' },
      },
      { durable: true, actionKey: 'select-mvp' },
    );
    expect(result.current.mvpSelection).toBeNull();
  });

  it('a new deal closes the picker', () => {
    const { result, rerender } = renderFlow(endedState());
    act(() => result.current.openMvpSelection());
    expect(result.current.mvpSelection).not.toBeNull();
    rerender({ state: endedState({ roleRevealRandomNonce: 'nonce-2' }) });
    expect(result.current.mvpSelection).toBeNull();
  });

  it.each([GameStatus.Ongoing, GameStatus.Ended])(
    'declares the %s restart confirmation and stops audio after success',
    async (status) => {
      const { result, submit, audio } = renderFlow(endedState({ status, gameSequence: 3 }));
      expect(result.current.hostControlConfirmations.restart).toEqual({
        title: '重新开始？',
        body:
          status === GameStatus.Ended
            ? '你尚未确认昨夜信息。之后可能无法查看复盘。'
            : '本局中止，回到准备。',
        facts: [
          ['清除', '本局进度'],
          ['保留', '座位和板子'],
          ['结算', status === GameStatus.Ended ? '本局已结算，奖励不会撤销。' : '不结算完成奖励。'],
        ],
        tone: 'danger',
        confirmLabel: '重新开始',
      });
      await act(async () => result.current.onHostControl('restart', HOST_ACTION_KEYS.restart));
      expect(audio.stopNarration).toHaveBeenCalledTimes(1);
      expect(audio.clearPreloaded).not.toHaveBeenCalled();
      expect(submit).toHaveBeenCalledWith(
        '重新开始',
        {
          type: 'werewolf.game.restart',
          gameSequence: 3,
          wasEnded: status === GameStatus.Ended,
        },
        { actionKey: 'restart' },
      );
      const stopOrder = vi.mocked(audio.stopNarration).mock.invocationCallOrder[0];
      const submitOrder = submit.mock.invocationCallOrder[0];
      if (stopOrder === undefined || submitOrder === undefined) throw new Error('[TEST] order');
      expect(stopOrder).toBeGreaterThan(submitOrder);
    },
  );

  it('does not stop audio if a stale restart is rejected', async () => {
    const { result, submit, audio } = renderFlow(endedState({ status: GameStatus.Ongoing }));
    submit.mockResolvedValue(false);
    await act(async () => result.current.onHostControl('restart', HOST_ACTION_KEYS.restart));
    expect(audio.stopNarration).not.toHaveBeenCalled();
    expect(audio.clearPreloaded).not.toHaveBeenCalled();
  });
});
