import {
  COMMAND_IN_FLIGHT_REASON,
  type RoomHostAction,
  type RoomPlayerAction,
} from '../RoomAction';
import {
  buildRoomActionZone,
  listRoomZoneKeyIds,
  type RoomActionZoneInput,
  type RoomZoneInteraction,
} from '../RoomActionZone';

const press = vi.fn();
const ready = { kind: 'ready', onPress: press } as const;

function player(key: string, extra: Partial<RoomPlayerAction> = {}): RoomPlayerAction {
  return { key, label: key, category: 'player', audience: 'participant', state: ready, ...extra };
}

function host(key: string, extra: Partial<RoomHostAction> = {}): RoomHostAction {
  return { key, label: key, category: 'host', icon: 'options-outline', state: ready, ...extra };
}

function input(overrides: Partial<RoomActionZoneInput> = {}): RoomActionZoneInput {
  return {
    gameType: 'werewolf',
    phase: 'playing',
    stepId: null,
    isHidden: false,
    isSubmitting: false,
    pendingActionKey: null,
    playerActions: { message: null, progress: null, actions: [], group: null },
    hostManagement: null,
    interaction: null,
    step: null,
    seatHint: null,
    ...overrides,
  };
}

function choices(zoneInput: RoomActionZoneInput) {
  const zone = buildRoomActionZone(zoneInput);
  if (zone.kind !== 'choices') throw new Error(`Expected choices, got ${zone.kind}`);
  return zone;
}

function keysOf(zoneInput: RoomActionZoneInput) {
  return choices(zoneInput).sections.flatMap((section) =>
    section.keys.map((key) => `${section.owner}:${key.label}:${key.role}`),
  );
}

describe('buildRoomActionZone', () => {
  it('is absent when nothing in the game awaits the viewer', () => {
    expect(buildRoomActionZone(input())).toEqual({ kind: 'absent' });
    const onlyTools = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [player('查看身份', { category: 'resource' })],
        group: null,
      },
    });
    expect(buildRoomActionZone(onlyTools)).toEqual({ kind: 'absent' });
  });

  it('keeps pending actions as primary keys, optional game actions as secondary, tools out', () => {
    const zoneInput = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [
          player('查看身份', { category: 'resource', isPending: true }),
          player('报名上警'),
          player('警长详情', { category: 'resource' }),
        ],
        group: null,
      },
    });
    expect(keysOf(zoneInput)).toEqual(['player:查看身份:primary', 'player:报名上警:secondary']);
    expect([...listRoomZoneKeyIds(zoneInput)]).toEqual(['player:查看身份', 'player:报名上警']);
  });

  it('lays a pending group out flat under its label, with the declining action quieter', () => {
    const zoneInput = input({
      step: { title: '不会用到', portrait: null },
      playerActions: {
        message: null,
        progress: null,
        actions: [],
        group: {
          key: 'witch:1',
          label: '女巫行动',
          audience: 'participant',
          isPending: true,
          actions: [player('对3号用解药'), player('用毒药'), player('不用技能', { isSkip: true })],
        },
      },
    });
    expect(choices(zoneInput).sections[0]?.title).toBe('女巫行动');
    expect(keysOf(zoneInput)).toEqual([
      'player:对3号用解药:primary',
      'player:用毒药:primary',
      'player:不用技能:secondary',
    ]);
  });

  it('titles ungrouped actions with the step and shows only the seat hint when seats take the tap', () => {
    const zone = choices(
      input({ step: { title: '预言家行动', portrait: null }, seatHint: '点座位查验' }),
    );
    expect(zone.sections).toMatchObject([{ owner: 'player', title: '预言家行动', keys: [] }]);
    expect(zone.seatHint).toBe('点座位查验');
    const titled = choices(
      input({
        step: { title: '猎人行动', portrait: null },
        playerActions: {
          message: null,
          progress: null,
          actions: [player('查看开枪状态', { isPending: true })],
          group: null,
        },
      }),
    );
    expect(titled.sections[0]?.title).toBe('猎人行动');
  });

  it('puts the host task under the viewer’s own actions, pending first, escape quieter', () => {
    const zoneInput = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [player('查看身份', { category: 'resource', isPending: true })],
        group: null,
      },
      hostManagement: {
        task: {
          kind: 'message',
          text: '请选择要出局的玩家',
          escapeActionKey: 'cancel',
          note: '备注',
        },
        pendingActionKeys: ['start'],
        actions: [host('cancel'), host('start'), host('fill-bots')],
      },
    });
    const zone = choices(zoneInput);
    expect(zone.sections.map((section) => section.owner)).toEqual(['player', 'host']);
    expect(zone.sections[1]).toMatchObject({ message: '请选择要出局的玩家', note: '备注' });
    expect(keysOf(zoneInput)).toEqual([
      'player:查看身份:primary',
      'host:start:primary',
      'host:cancel:secondary',
    ]);
  });

  it('gives the step portrait to the viewer’s own section only, never to the host task', () => {
    const seer = { url: '/avatars/seer.webp', roleId: 'seer', gameType: 'werewolf' } as const;
    const zone = choices(
      input({
        step: { title: '预言家行动', portrait: seer },
        playerActions: {
          message: null,
          progress: null,
          actions: [player('不用技能', { isPending: true })],
          group: null,
        },
        hostManagement: {
          task: { kind: 'message', text: '等待玩家行动' },
          pendingActionKeys: ['mark-bots'],
          actions: [host('mark-bots')],
        },
      }),
    );
    expect(zone.sections.map((section) => [section.owner, section.portrait])).toEqual([
      ['player', seer],
      ['host', null],
    ]);
  });

  it('offers every option of a host choice and draws the destructive one as danger', () => {
    const zoneInput = input({
      hostManagement: {
        task: { kind: 'choice', actionKeys: ['review', 'restart'] },
        actions: [host('review'), host('restart', { category: 'danger' })],
      },
    });
    expect(keysOf(zoneInput)).toEqual(['host:review:primary', 'host:restart:danger']);
  });

  it('replaces a host task that opens a group with the group’s actions', () => {
    const zoneInput = input({
      hostManagement: {
        task: { kind: 'action', actionKey: 'last-night' },
        actions: [host('last-night'), host('deaths'), host('details')],
        group: { actionKey: 'last-night', actionKeys: ['deaths', 'details'] },
      },
    });
    expect(keysOf(zoneInput)).toEqual(['host:deaths:primary', 'host:details:primary']);
  });

  it('shows an interaction in place of the choices and nothing while narration plays', () => {
    const interaction: RoomZoneInteraction = {
      kind: 'notice',
      portrait: null,
      isResult: true,
      title: '查验结果',
      text: '5号是好人',
      isSubmitting: false,
      onAcknowledge: press,
    };
    const withActions = input({
      interaction,
      playerActions: {
        message: null,
        progress: null,
        actions: [player('查验', { isPending: true })],
        group: null,
      },
    });
    expect(buildRoomActionZone(withActions)).toEqual({ kind: 'interaction', interaction });
    expect(buildRoomActionZone({ ...withActions, isHidden: true })).toEqual({ kind: 'absent' });
  });

  it('locks other commands while one is submitting and leaves dialog entries alone', () => {
    const zone = choices(
      input({
        isSubmitting: true,
        pendingActionKey: 'vote',
        playerActions: {
          message: null,
          progress: null,
          actions: [
            player('vote', { isPending: true }),
            player('skip'),
            player('open-panel', { opensDialog: true }),
          ],
          group: null,
        },
      }),
    );
    expect(zone.sections[0]?.keys.map((key) => key.state)).toEqual([
      { kind: 'busy' },
      { kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON },
      ready,
    ]);
  });

  it('rejects a group of one action and an empty blocked reason', () => {
    const single = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [],
        group: {
          key: 'g',
          label: '分组',
          audience: 'participant',
          isPending: true,
          actions: [player('only')],
        },
      },
    });
    expect(() => buildRoomActionZone(single)).toThrow('fewer than two actions');
    const emptyReason = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [player('a', { isPending: true, state: { kind: 'blocked', reason: ' ' } })],
        group: null,
      },
    });
    expect(() => buildRoomActionZone(emptyReason)).toThrow('empty blocked reason');
  });
});
