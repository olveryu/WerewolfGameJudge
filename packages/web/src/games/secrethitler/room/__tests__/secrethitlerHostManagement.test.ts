import {
  SECRETHITLER_PHASES,
  type SecrethitlerState,
} from '@game-judge/game-engine/games/secrethitler/public';

import { applyAudioPlaybackLock } from '@/features/room/model/audioPlaybackLock';
import type { RoomCommandFlight } from '@/features/room/model/hostManagementActions';
import { COMMAND_IN_FLIGHT_REASON } from '@/features/room/model/RoomAction';
import {
  buildSecrethitlerPhaseStates,
  buildSecrethitlerTestLobby,
  sendSecrethitlerSeatCommand,
  startSecrethitlerTestGame,
} from '@/test-utils/secrethitlerState';

import { createSecrethitlerHostManagement } from '../secrethitlerRoomAdapter';

const submit = vi.fn(async () => true);
const music = vi.fn();
const phases = buildSecrethitlerPhaseStates();
const denied = { isAllowed: false, reason: null } as const;

const IDLE_FLIGHT: RoomCommandFlight = { isSubmitting: false, pendingActionKey: null };

function model(state: SecrethitlerState, flight: RoomCommandFlight = IDLE_FLIGHT) {
  return createSecrethitlerHostManagement({
    state,
    flight,
    submit,
    onMusicSettings: music,
    review: state.phase.kind === 'ended' ? { isEnabled: true, onPress: vi.fn() } : null,
    capabilities: {
      canConfigureGame: denied,
      canFillBots: denied,
      canClearSeats: denied,
      canShareRoom: denied,
    },
  });
}

function stateFor(phase: SecrethitlerState['phase']['kind']) {
  const state = phases.get(phase);
  if (state === undefined) throw new Error(`Missing ${phase}`);
  return state;
}

it.each(SECRETHITLER_PHASES)('preserves the host action inventory in %s', (phase) => {
  const panel = model(stateFor(phase));
  const keys = panel.actions.map((action) => action.key);
  expect(keys.includes('restart')).toBe(phase !== 'lobby');
  expect(keys.includes('music-settings')).toBe(['lobby', 'viewing'].includes(phase));
  expect(panel.actions.length).toBeGreaterThan(0);
});

it('dispatches restart only after confirmation', async () => {
  submit.mockClear();
  const state = stateFor('election');
  const restart = model(state).actions.find((action) => action.key === 'restart');
  if (restart?.state.kind !== 'ready') throw new Error('Missing restart');
  expect(restart.confirmation).toMatchObject({
    title: '重新开始？',
    tone: 'danger',
    confirmLabel: '重新开始',
  });
  expect(restart.confirmation?.body).toContain('不结算完成奖励');
  restart.state.onPress();
  expect(submit).toHaveBeenCalledWith(
    '重新开始',
    {
      type: 'secrethitler.game.restart',
      gameSequence: state.gameSequence,
      wasEnded: false,
    },
    { actionKey: 'restart' },
  );
});

it('warns about the settled round and review before restarting an ended game', async () => {
  submit.mockClear();
  const state = stateFor('ended');
  const restart = model(state).actions.find((action) => action.key === 'restart');
  if (restart?.state.kind !== 'ready') throw new Error('Missing restart');
  expect(restart.confirmation).toMatchObject({ title: '重新开始？', tone: 'danger' });
  expect(restart.confirmation?.body).toContain('本局已结算');
  expect(restart.confirmation?.body).toContain('复盘');
  restart.state.onPress();
  expect(submit).toHaveBeenCalledWith(
    '重新开始',
    {
      type: 'secrethitler.game.restart',
      gameSequence: state.gameSequence,
      wasEnded: true,
    },
    { actionKey: 'restart' },
  );
});

it('keeps the blocked start task separate from bulk viewing and removes viewing when complete', () => {
  submit.mockClear();
  const state = stateFor('viewing');
  const panel = model(state);
  const action = panel.actions.find((entry) => entry.key === 'mark-bots-viewed');
  if (action?.state.kind !== 'ready') throw new Error('Missing bulk viewing');
  expect(action.confirmation?.title).toBe('标记机器人已查看？');
  action.state.onPress();
  expect(submit).toHaveBeenCalledWith(
    '标记机器人已查看',
    {
      type: 'secrethitler.bots.markAllBotsViewed',
    },
    { actionKey: 'mark-bots-viewed' },
  );
  expect(panel.task).toMatchObject({ kind: 'action', actionKey: 'start-game' });
  expect(panel.actions.find((entry) => entry.key === 'start-game')?.state.kind).toBe('blocked');
  const viewed = sendSecrethitlerSeatCommand(state, 0, {
    type: 'secrethitler.bots.markAllBotsViewed',
  });
  expect(model(viewed).actions.some((entry) => entry.key === 'mark-bots-viewed')).toBe(false);
});

it('marks start only after the seated host views their identity', () => {
  const state = stateFor('viewing');
  expect(model(stateFor('lobby')).pendingActionKeys).toEqual(['assign-roles']);
  expect(model(state).pendingActionKeys).toEqual([]);
  const hostViewed = sendSecrethitlerSeatCommand(state, 0, {
    type: 'secrethitler.role.viewed',
  });
  expect(model(hostViewed).pendingActionKeys).toEqual(['start-game']);
});

it('locks all host commands during opening and closing narration without dropping the buttons', () => {
  const narrated: SecrethitlerState[] = [];
  startSecrethitlerTestGame(buildSecrethitlerTestLobby(), (state) => {
    if (state.isAudioPlaying) narrated.push(state);
  });
  expect(narrated.map((state) => state.phase.kind)).toEqual(['night', 'election']);
  for (const state of narrated) {
    const locked = applyAudioPlaybackLock(model(state), {
      isAudioPlaying: true,
      exemptActionKeys: new Set<string>(),
    });
    const actions = locked.actions;
    expect(actions.some((action) => action.key === 'restart')).toBe(true);
    for (const action of actions) {
      expect(action.state.kind).toBe('blocked');
      expect(action.state).not.toHaveProperty('onPress');
    }
  }
});

it('dispatches night bot confirmation and disables mutating tools while submitting', () => {
  submit.mockClear();
  const state = stateFor('night');
  const action = model(state).actions.find((entry) => entry.key === 'mark-bots-confirmed');
  if (action?.state.kind !== 'ready') throw new Error('Missing bot confirmation');
  expect(action.confirmation?.title).toBe('标记机器人已确认？');
  action.state.onPress();
  expect(submit).toHaveBeenCalledWith(
    '标记机器人已确认',
    {
      type: 'secrethitler.bots.markAllBotsGroupConfirmed',
    },
    { actionKey: 'mark-bots-confirmed' },
  );
  for (const entry of model(state, { isSubmitting: true, pendingActionKey: 'mark-bots-confirmed' })
    .actions) {
    expect(entry.state).toEqual(
      entry.key === 'mark-bots-confirmed'
        ? { kind: 'busy' }
        : { kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON },
    );
  }
  const settings = model(stateFor('lobby')).actions.find((entry) => entry.key === 'music-settings');
  if (settings?.state.kind !== 'ready') throw new Error('Missing music settings');
  settings.state.onPress();
  expect(music).toHaveBeenCalled();
});
