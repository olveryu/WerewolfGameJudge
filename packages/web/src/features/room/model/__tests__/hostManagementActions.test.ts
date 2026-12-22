import type { KeyGroupFlight } from '@/components/keyPress';
import { pressRoomKey, roomKeyState } from '@/test-utils/keyGroup';

import {
  buildAssignRolesAction,
  buildClearSeatsAction,
  buildCommandHostAction,
  buildEnabledHostAction,
  buildFillBotsAction,
  buildHostPressAction,
  buildMarkBotsViewedAction,
  buildResetToLobbyAction,
  buildSkipTurnAction,
  buildStartGameAction,
  buildViewingHostWaitMessage,
  createViewingBeginGate,
  HOST_ACTION_KEYS,
  hostActionTask,
  hostMessageTask,
  hostMovesTask,
  projectViewingProgress,
  type RoomHostActionDescriptor,
  type RoomHostPress,
} from '../hostManagementActions';
import { COMMAND_IN_FLIGHT_REASON } from '../RoomAction';

const inFlight = (pendingKey: string | null): KeyGroupFlight => ({ inFlight: true, pendingKey });
/** A command that resolves at once: these builders only bind it, they never await it. */
const noop = async () => undefined;

describe('host management action builders', () => {
  it('builds the unified start action as a submit key under the shared key and testID', () => {
    const submit = vi.fn(noop);
    const action = buildStartGameAction({ submit });
    expect(action).toMatchObject({
      key: 'start-game',
      label: '开始游戏',
      icon: 'play-outline',
      category: 'host',
      testID: 'start-game-button',
      press: { kind: 'submit', submit: { key: 'start-game', label: '开始游戏' } },
    });
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledTimes(1);
    // A command builder hands its own key to the press as the actionKey to submit with.
    expect(submit).toHaveBeenCalledWith(HOST_ACTION_KEYS.startGame);
  });

  it('opens a choice from the same start key when a game picks something for the round', () => {
    const onPress = vi.fn();
    const action = buildStartGameAction({ onPress, opensDialog: true });
    expect(action).toMatchObject({
      key: 'start-game',
      label: '开始游戏',
      category: 'host',
      testID: 'start-game-button',
      press: { kind: 'open' },
    });
    pressRoomKey(action);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('builds the chassis assign action with the fixed vocabulary', () => {
    const action = buildAssignRolesAction({ submit: noop });
    expect(action).toMatchObject({
      key: 'assign-roles',
      label: '分配角色',
      testID: 'assign-roles-button',
    });
  });

  it('marks reset-to-lobby as the explicit stage-menu abort action', () => {
    expect(
      buildResetToLobbyAction({
        category: 'danger',
        submit: noop,
        confirmation: { title: '重新开始？', tone: 'danger' },
      }),
    ).toMatchObject({
      key: 'restart',
      category: 'danger',
      stageMenuRole: 'abort',
    });
  });

  it('takes its category from the caller: an abort mid-round, the next step after the round', () => {
    const confirmation = { title: '重新开始？', tone: 'danger' } as const;
    expect(buildResetToLobbyAction({ category: 'host', submit: noop, confirmation })).toMatchObject(
      { key: 'restart', category: 'host', confirmation, stageMenuRole: 'abort' },
    );
  });

  it('builds the skip of one turn as a host command whose question names that turn', () => {
    const submit = vi.fn(noop);
    const confirmation = {
      title: '跳过 3 号本回合？',
      body: '已记的提问保留',
      confirmLabel: '跳过',
      subject: '1:4',
    } as const;
    const action = buildSkipTurnAction({ submit, confirmation });
    expect(action).toMatchObject({
      key: 'skip-turn',
      label: '跳过本回合',
      category: 'host',
      testID: 'skip-turn-button',
      stageMenuRole: 'skipTurn',
      confirmation,
    });
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledExactlyOnceWith(HOST_ACTION_KEYS.skipTurn);
  });

  it('carries the reason into the blocked press', () => {
    const action = buildStartGameAction({
      submit: noop,
      isEnabled: false,
      disabledReason: '座位尚未坐满',
    });
    expect(action).toMatchObject({
      key: 'start-game',
      press: { kind: 'blocked', reason: '座位尚未坐满' },
    });
    expect(roomKeyState(action)).not.toHaveProperty('onPress');
  });

  it('defaults the disabled reason to null', () => {
    const action = buildStartGameAction({ submit: noop, isEnabled: false });
    expect(roomKeyState(action)).toEqual({ kind: 'blocked', reason: null });
  });

  it('builds host tasks that reference sheet actions by key only', () => {
    expect(hostActionTask(HOST_ACTION_KEYS.startGame)).toEqual({
      kind: 'moves',
      moves: [{ actionKey: 'start-game', standing: 'awaited' }],
    });
    expect(hostMessageTask('等待', { escapeActionKey: 'mark-bots-viewed' })).toEqual({
      kind: 'message',
      text: '等待',
      escapeActionKey: 'mark-bots-viewed',
    });
    expect(hostActionTask('x', { note: 'n' })).toEqual({
      kind: 'moves',
      moves: [{ actionKey: 'x', standing: 'awaited' }],
      note: 'n',
    });
    // Each move carries its own standing: the weight is looked up from it, not from its position.
    expect(
      hostMovesTask([
        { actionKey: 'restart', standing: 'available' },
        { actionKey: 'grant', standing: 'awaited' },
      ]),
    ).toEqual({
      kind: 'moves',
      moves: [
        { actionKey: 'restart', standing: 'available' },
        { actionKey: 'grant', standing: 'awaited' },
      ],
    });
  });
});

describe('room command keys read the room group', () => {
  const commandBuilders = [
    ['start-game', buildStartGameAction],
    ['assign-roles', buildAssignRolesAction],
    ['fill-bots', buildFillBotsAction],
    ['clear-seats', buildClearSeatsAction],
  ] as const;

  it.each(commandBuilders)('%s is busy while its own command is in flight', (key, build) => {
    const action = build({ submit: noop });
    expect(action.key).toBe(key);
    expect(roomKeyState(action, inFlight(key))).toEqual({ kind: 'busy' });
  });

  it.each(commandBuilders)('%s is held while another command is in flight', (key, build) => {
    const action = build({ submit: noop });
    expect(action.key).toBe(key);
    expect(roomKeyState(action, inFlight('some-other-key'))).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });

  type Submit = (actionKey: string) => Promise<unknown>;
  it.each([
    ['start-game', (submit: Submit) => buildStartGameAction({ submit })],
    ['assign-roles', (submit: Submit) => buildAssignRolesAction({ submit })],
    ['fill-bots', (submit: Submit) => buildFillBotsAction({ submit })],
    ['clear-seats', (submit: Submit) => buildClearSeatsAction({ submit })],
    [
      'restart',
      (submit: Submit) =>
        buildResetToLobbyAction({
          category: 'host',
          confirmation: { title: '重新开始？', tone: 'danger' },
          submit,
        }),
    ],
    [
      'mark-bots-viewed',
      (submit: Submit) => buildMarkBotsViewedAction({ viewedNoun: '身份', submit }),
    ],
  ] as const)('%s hands its own key to the press as the actionKey to submit with', (key, build) => {
    const submit = vi.fn<Submit>(noop);
    const action = build(submit);
    expect(action.key).toBe(key);
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith(key);
  });

  it('holds every key for a command submitted with no action key', () => {
    const action = buildStartGameAction({ submit: noop });
    expect(roomKeyState(action, inFlight(null))).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });

  it('keeps a business block over the flight: a blocked key starts nothing to be busy with', () => {
    const blocked = buildStartGameAction({
      submit: noop,
      isEnabled: false,
      disabledReason: '座位尚未坐满',
    });
    expect(roomKeyState(blocked, inFlight('start-game'))).toEqual({
      kind: 'blocked',
      reason: '座位尚未坐满',
    });
    expect(roomKeyState(blocked)).toEqual({ kind: 'blocked', reason: '座位尚未坐满' });
  });

  it('keys reset-to-lobby and the bot shortcut by their fixed keys', () => {
    const confirmation = { title: '重新开始？', tone: 'danger' } as const;
    expect(
      roomKeyState(
        buildResetToLobbyAction({ category: 'host', submit: noop, confirmation }),
        inFlight('restart'),
      ),
    ).toEqual({ kind: 'busy' });
    expect(
      roomKeyState(
        buildMarkBotsViewedAction({ viewedNoun: '身份', submit: noop }),
        inFlight('mark-bots-viewed'),
      ),
    ).toEqual({ kind: 'busy' });
  });
});

describe('command host action', () => {
  const descriptor: RoomHostActionDescriptor = {
    key: 'sample-action',
    label: '示例操作',
    icon: 'checkmark-done-outline',
    category: 'host',
    testID: 'sample-action-button',
  };

  it('is ready while the room is idle and submits under the descriptor key', () => {
    const submit = vi.fn(noop);
    const action = buildCommandHostAction(descriptor, submit);
    expect(action).toMatchObject({ ...descriptor, press: { kind: 'submit' } });
    expect(roomKeyState(action).kind).toBe('ready');
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledTimes(1);
    // The descriptor's key is the one source of the actionKey the press submits with.
    expect(submit).toHaveBeenCalledWith('sample-action');
  });

  it('is busy while its own key is in flight, with no handler', () => {
    const action = buildCommandHostAction(descriptor, noop);
    expect(roomKeyState(action, inFlight('sample-action'))).toEqual({ kind: 'busy' });
  });

  it('is held with the in-flight reason while another key is in flight', () => {
    const action = buildCommandHostAction(descriptor, noop);
    expect(roomKeyState(action, inFlight('other-action'))).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });

  it('builds an open key from a descriptor: always ready, even while a command runs', () => {
    const onPress = vi.fn();
    const action = buildEnabledHostAction(
      {
        key: 'night-review',
        label: '本局复盘',
        icon: 'document-text-outline',
        category: 'resource',
      },
      onPress,
    );
    expect(action).toMatchObject({ key: 'night-review', press: { kind: 'open' } });
    expect(roomKeyState(action, inFlight('other-action')).kind).toBe('ready');
    pressRoomKey(action);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('host press action', () => {
  const descriptor: RoomHostActionDescriptor = {
    key: 'record',
    label: '查看记录',
    icon: 'moon-outline',
    category: 'resource',
    testID: 'record-button',
  };
  const command = (submit: (actionKey: string) => Promise<unknown> = noop): RoomHostPress => ({
    kind: 'submit',
    submit,
  });

  it('draws an open press as an open key: it submits nothing, so reads no flight', () => {
    const onPress = vi.fn();
    const action = buildHostPressAction(descriptor, { kind: 'open', onPress });
    expect(action).toEqual(buildEnabledHostAction(descriptor, onPress));
    pressRoomKey(action);
    expect(onPress).toHaveBeenCalledExactlyOnceWith();
  });

  it('hands a submit press its own key while the room is idle', () => {
    const submit = vi.fn(noop);
    pressRoomKey(buildHostPressAction(descriptor, command(submit)));
    expect(submit).toHaveBeenCalledExactlyOnceWith('record');
  });

  it('draws a submit press busy for its own flight and held for another', () => {
    const action = buildHostPressAction(descriptor, command());
    expect(roomKeyState(action, inFlight('record'))).toEqual({ kind: 'busy' });
    expect(roomKeyState(action, inFlight('other'))).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });
});

describe('viewing begin gate', () => {
  it('projects counts from the participant set, ignoring records outside it', () => {
    expect(projectViewingProgress([{ seat: 0 }, { seat: 1 }, { seat: 2 }], [0, 2, 7])).toEqual({
      viewedCount: 2,
      totalSeats: 3,
    });
  });

  it('opens only when every participant has viewed', () => {
    expect(
      createViewingBeginGate({
        viewedCount: 3,
        totalSeats: 3,
        notViewedCopy: '还有玩家未查看',
      }),
    ).toEqual({ allViewed: true, isEnabled: true, disabledReason: null });
    expect(
      createViewingBeginGate({
        viewedCount: 2,
        totalSeats: 3,
        notViewedCopy: '还有玩家未查看',
      }),
    ).toEqual({ allViewed: false, isEnabled: false, disabledReason: '还有玩家未查看' });
  });

  it('leaves the in-flight lock to the begin key reading the room flight', () => {
    const gate = createViewingBeginGate({
      viewedCount: 3,
      totalSeats: 3,
      notViewedCopy: '还有玩家未查看',
    });
    expect(gate).toEqual({ allViewed: true, isEnabled: true, disabledReason: null });
    const begin = (flight: KeyGroupFlight) =>
      roomKeyState(
        buildStartGameAction({
          submit: noop,
          isEnabled: gate.isEnabled,
          disabledReason: gate.disabledReason,
        }),
        flight,
      );
    expect(begin(inFlight('start-game'))).toEqual({ kind: 'busy' });
    expect(begin(inFlight('mark-bots-viewed'))).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });

  it('keeps the host wait line exactly as long as the gate stays closed', () => {
    for (const progress of [
      { viewedCount: 0, totalSeats: 0 },
      { viewedCount: 1, totalSeats: 3 },
      { viewedCount: 3, totalSeats: 3 },
    ]) {
      const gate = createViewingBeginGate({ ...progress, notViewedCopy: '还有玩家未查看' });
      expect(buildViewingHostWaitMessage(progress, '身份')).toBe(
        gate.isEnabled ? null : '等待全员查看身份',
      );
    }
  });

  it('never opens for an empty participant set', () => {
    expect(
      createViewingBeginGate({
        viewedCount: 0,
        totalSeats: 0,
        notViewedCopy: '还有玩家未查看',
      }),
    ).toEqual({ allViewed: false, isEnabled: false, disabledReason: '还有玩家未查看' });
  });
});
