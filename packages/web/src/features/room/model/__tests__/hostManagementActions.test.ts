import {
  buildAssignRolesAction,
  buildClearSeatsAction,
  buildCommandHostAction,
  buildEnabledHostAction,
  buildFillBotsAction,
  buildHostPressAction,
  buildMarkBotsViewedAction,
  buildResetToLobbyAction,
  buildStartGameAction,
  createViewingBeginGate,
  HOST_ACTION_KEYS,
  hostActionTask,
  hostMessageTask,
  hostMovesTask,
  projectViewingProgress,
  type RoomCommandFlight,
  type RoomHostActionDescriptor,
  type RoomHostPress,
} from '../hostManagementActions';
import { COMMAND_IN_FLIGHT_REASON } from '../RoomAction';

const IDLE: RoomCommandFlight = { isSubmitting: false, pendingActionKey: null };
const inFlight = (pendingActionKey: string | null): RoomCommandFlight => ({
  isSubmitting: true,
  pendingActionKey,
});

describe('host management action builders', () => {
  it('builds the unified start action with the shared key and testID', () => {
    const onPress = vi.fn();
    const action = buildStartGameAction({ onPress, flight: IDLE });
    expect(action).toMatchObject({
      key: 'start-game',
      label: '开始游戏',
      icon: 'play-outline',
      category: 'host',
      testID: 'start-game-button',
      state: { kind: 'ready' },
    });
    if (action.state.kind === 'ready') action.state.onPress();
    expect(onPress).toHaveBeenCalledTimes(1);
    // A command builder hands its own key to the press as the actionKey to submit with.
    expect(onPress).toHaveBeenCalledWith(HOST_ACTION_KEYS.startGame);
  });

  it('builds the chassis assign action with the fixed vocabulary', () => {
    const action = buildAssignRolesAction({ onPress: () => undefined, flight: IDLE });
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
        onPress: () => undefined,
        confirmation: { title: '重新开始？', tone: 'danger' },
        flight: IDLE,
      }),
    ).toMatchObject({
      key: 'restart',
      category: 'danger',
      stageMenuRole: 'abort',
    });
  });

  it('takes its category from the caller: an abort mid-round, the next step after the round', () => {
    const confirmation = { title: '重新开始？', tone: 'danger' } as const;
    expect(
      buildResetToLobbyAction({
        category: 'host',
        onPress: () => undefined,
        confirmation,
        flight: IDLE,
      }),
    ).toMatchObject({ key: 'restart', category: 'host', confirmation, stageMenuRole: 'abort' });
  });

  it('carries the reason into the blocked state', () => {
    const action = buildStartGameAction({
      onPress: () => undefined,
      isEnabled: false,
      disabledReason: '座位尚未坐满',
      flight: IDLE,
    });
    expect(action).toMatchObject({
      key: 'start-game',
      state: { kind: 'blocked', reason: '座位尚未坐满' },
    });
    expect(action.state).not.toHaveProperty('onPress');
  });

  it('defaults the disabled reason to null', () => {
    const action = buildStartGameAction({
      onPress: () => undefined,
      isEnabled: false,
      flight: IDLE,
    });
    expect(action.state).toEqual({ kind: 'blocked', reason: null });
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

describe('room command keys read the room flight', () => {
  const commandBuilders = [
    ['start-game', buildStartGameAction],
    ['assign-roles', buildAssignRolesAction],
    ['fill-bots', buildFillBotsAction],
    ['clear-seats', buildClearSeatsAction],
  ] as const;

  it.each(commandBuilders)('%s is busy while its own command is in flight', (key, build) => {
    const action = build({ onPress: () => undefined, flight: inFlight(key) });
    expect(action.key).toBe(key);
    expect(action.state).toEqual({ kind: 'busy' });
  });

  it.each(commandBuilders)('%s is held while another command is in flight', (key, build) => {
    const action = build({ onPress: () => undefined, flight: inFlight('some-other-key') });
    expect(action.key).toBe(key);
    expect(action.state).toEqual({ kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON });
  });

  it.each([
    [
      'start-game',
      (onPress: (actionKey: string) => void) => buildStartGameAction({ onPress, flight: IDLE }),
    ],
    [
      'assign-roles',
      (onPress: (actionKey: string) => void) => buildAssignRolesAction({ onPress, flight: IDLE }),
    ],
    [
      'fill-bots',
      (onPress: (actionKey: string) => void) => buildFillBotsAction({ onPress, flight: IDLE }),
    ],
    [
      'clear-seats',
      (onPress: (actionKey: string) => void) => buildClearSeatsAction({ onPress, flight: IDLE }),
    ],
    [
      'restart',
      (onPress: (actionKey: string) => void) =>
        buildResetToLobbyAction({
          category: 'host',
          confirmation: { title: '重新开始？', tone: 'danger' },
          onPress,
          flight: IDLE,
        }),
    ],
    [
      'mark-bots-viewed',
      (onPress: (actionKey: string) => void) =>
        buildMarkBotsViewedAction({ viewedNoun: '身份', onPress, flight: IDLE }),
    ],
  ] as const)('%s hands its own key to the press as the actionKey to submit with', (key, build) => {
    const onPress = vi.fn<(actionKey: string) => void>();
    const action = build(onPress);
    expect(action.key).toBe(key);
    if (action.state.kind !== 'ready') throw new Error('[TEST] expected a ready action');
    action.state.onPress();
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledWith(key);
  });

  it('holds every key for a command submitted with no action key', () => {
    const action = buildStartGameAction({ onPress: () => undefined, flight: inFlight(null) });
    expect(action.state).toEqual({ kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON });
  });

  it('lets the flight win over a business block, and the business block decide when idle', () => {
    const blocked = { onPress: () => undefined, isEnabled: false, disabledReason: '座位尚未坐满' };
    expect(buildStartGameAction({ ...blocked, flight: inFlight('start-game') }).state).toEqual({
      kind: 'busy',
    });
    expect(buildStartGameAction({ ...blocked, flight: IDLE }).state).toEqual({
      kind: 'blocked',
      reason: '座位尚未坐满',
    });
  });

  it('keys reset-to-lobby and the bot shortcut by their fixed keys', () => {
    const confirmation = { title: '重新开始？', tone: 'danger' } as const;
    expect(
      buildResetToLobbyAction({
        category: 'host',
        onPress: () => undefined,
        confirmation,
        flight: inFlight('restart'),
      }).state,
    ).toEqual({ kind: 'busy' });
    expect(
      buildMarkBotsViewedAction({
        viewedNoun: '身份',
        onPress: () => undefined,
        flight: inFlight('mark-bots-viewed'),
      }).state,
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

  it('binds the press handler while no command is in flight', () => {
    const onPress = vi.fn();
    const action = buildCommandHostAction(descriptor, IDLE, onPress);
    expect(action).toMatchObject({ ...descriptor, state: { kind: 'ready' } });
    if (action.state.kind === 'ready') action.state.onPress();
    expect(onPress).toHaveBeenCalledTimes(1);
    // The descriptor's key is the one source of the actionKey the press submits with.
    expect(onPress).toHaveBeenCalledWith('sample-action');
  });

  it('is busy while its own key is in flight, with no handler', () => {
    const action = buildCommandHostAction(descriptor, inFlight('sample-action'), () => undefined);
    expect(action).toMatchObject({ ...descriptor, state: { kind: 'busy' } });
    expect(action.state).not.toHaveProperty('onPress');
  });

  it('is held with the in-flight reason while another key is in flight', () => {
    const action = buildCommandHostAction(descriptor, inFlight('other-action'), () => undefined);
    expect(action).toMatchObject({
      ...descriptor,
      state: { kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON },
    });
    expect(action.state).not.toHaveProperty('onPress');
  });

  it('builds an enabled action from a descriptor without a loading declaration', () => {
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
    expect(action).toMatchObject({ key: 'night-review', state: { kind: 'ready' } });
    if (action.state.kind === 'ready') action.state.onPress();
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
  const command = (flight: RoomCommandFlight, onPress = vi.fn()): RoomHostPress => ({
    kind: 'command',
    flight,
    onPress,
  });

  it('draws a view press as a plain enabled action: it submits nothing, so reads no flight', () => {
    const onPress = vi.fn();
    const action = buildHostPressAction(descriptor, { kind: 'view', onPress });
    expect(action).toEqual(buildEnabledHostAction(descriptor, onPress));
    if (action.state.kind === 'ready') action.state.onPress();
    expect(onPress).toHaveBeenCalledExactlyOnceWith();
  });

  it('hands a command press its own key while the room is idle', () => {
    const onPress = vi.fn();
    const action = buildHostPressAction(descriptor, command(IDLE, onPress));
    if (action.state.kind !== 'ready') throw new Error('Expected a ready command key');
    action.state.onPress();
    expect(onPress).toHaveBeenCalledExactlyOnceWith('record');
  });

  it('draws a command press busy for its own flight and held for another', () => {
    expect(buildHostPressAction(descriptor, command(inFlight('record'))).state).toEqual({
      kind: 'busy',
    });
    expect(buildHostPressAction(descriptor, command(inFlight('other'))).state).toEqual({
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
    const begin = (flight: RoomCommandFlight) =>
      buildStartGameAction({
        onPress: () => undefined,
        isEnabled: gate.isEnabled,
        disabledReason: gate.disabledReason,
        flight,
      }).state;
    expect(begin(inFlight('start-game'))).toEqual({ kind: 'busy' });
    expect(begin(inFlight('mark-bots-viewed'))).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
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
