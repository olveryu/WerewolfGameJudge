import {
  projectSecrethitlerStateForUser,
  SECRETHITLER_PHASES,
  type SecrethitlerState,
} from '@game-judge/game-engine/games/secrethitler/public';

import { applyAudioPlaybackLock } from '@/features/room/model/audioPlaybackLock';
import { COMMAND_IN_FLIGHT_REASON } from '@/features/room/model/RoomAction';
import { assertRoomKeyKind, pressRoomKey, roomKeyState } from '@/test-utils/keyGroup';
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

function model(state: SecrethitlerState) {
  return createSecrethitlerHostManagement({
    state: projectSecrethitlerStateForUser(state, 'host'),
    submit,
    onMusicSettings: music,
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
  assertRoomKeyKind(restart, 'ready');
  expect(restart.confirmation).toMatchObject({
    title: '重新开始？',
    tone: 'danger',
    confirmLabel: '重新开始',
  });
  expect(restart.confirmation?.facts).toContainEqual(['结算', '不结算完成奖励。']);
  pressRoomKey(restart);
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
  assertRoomKeyKind(restart, 'ready');
  expect(restart.confirmation).toMatchObject({ title: '重新开始？', tone: 'danger' });
  expect(restart.confirmation?.facts).toContainEqual(['结算', '本局已结算，奖励不会撤销。']);
  expect(restart.confirmation?.body).toContain('复盘');
  pressRoomKey(restart);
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
  assertRoomKeyKind(action, 'ready');
  expect(action.confirmation?.title).toBe('标记机器人已查看？');
  pressRoomKey(action);
  expect(submit).toHaveBeenCalledWith(
    '标记机器人已查看',
    {
      type: 'secrethitler.bots.markAllBotsViewed',
      gameSequence: state.gameSequence,
    },
    { actionKey: 'mark-bots-viewed' },
  );
  expect(panel.task).toMatchObject({
    kind: 'moves',
    moves: [{ actionKey: 'start-game', standing: 'awaited' }],
  });
  expect(roomKeyState(panel.actions.find((entry) => entry.key === 'start-game'))?.kind).toBe(
    'blocked',
  );
  const viewed = sendSecrethitlerSeatCommand(state, 0, {
    type: 'secrethitler.bots.markAllBotsViewed',
    gameSequence: state.gameSequence,
  });
  expect(model(viewed).actions.some((entry) => entry.key === 'mark-bots-viewed')).toBe(false);
});

it('marks start only after the seated host views their identity', () => {
  const state = stateFor('viewing');
  expect(model(stateFor('lobby')).pendingActionKeys).toEqual(['assign-roles']);
  expect(model(state).pendingActionKeys).toEqual([]);
  const hostViewed = sendSecrethitlerSeatCommand(state, 0, {
    type: 'secrethitler.role.viewed',
    gameSequence: state.gameSequence,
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
      expect(roomKeyState(action).kind).toBe('blocked');
      expect(roomKeyState(action)).not.toHaveProperty('onPress');
    }
  }
});

it('dispatches night bot confirmation and disables mutating tools while submitting', () => {
  submit.mockClear();
  const state = stateFor('night');
  const action = model(state).actions.find((entry) => entry.key === 'mark-bots-confirmed');
  assertRoomKeyKind(action, 'ready');
  expect(action.confirmation?.title).toBe('标记机器人已确认？');
  pressRoomKey(action);
  expect(submit).toHaveBeenCalledWith(
    '标记机器人已确认',
    {
      type: 'secrethitler.bots.markAllBotsGroupConfirmed',
    },
    { actionKey: 'mark-bots-confirmed' },
  );
  for (const entry of model(state).actions) {
    expect(roomKeyState(entry, { inFlight: true, pendingKey: 'mark-bots-confirmed' })).toEqual(
      entry.key === 'mark-bots-confirmed'
        ? { kind: 'busy' }
        : { kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON },
    );
  }
  const settings = model(stateFor('lobby')).actions.find((entry) => entry.key === 'music-settings');
  assertRoomKeyKind(settings, 'ready');
  pressRoomKey(settings);
  expect(music).toHaveBeenCalled();
});
