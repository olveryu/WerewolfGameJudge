import { buildReviewBottomButton } from '@/features/room/review/roomReviewActions';

import {
  COMMAND_IN_FLIGHT_REASON,
  type RoomActionKind,
  type RoomHostAction,
  type RoomPlayerAction,
} from '../RoomAction';
import {
  buildRoomActionZone,
  listRoomZoneKeyIds,
  type RoomActionZoneInput,
  type RoomZoneInteraction,
} from '../RoomActionZone';
import { buildRoundRecordAction } from '../roundRecordAction';

const press = vi.fn();
const ready = { kind: 'ready', onPress: press } as const;

type ActionExtra<T> = Partial<Omit<T, keyof RoomActionKind>>;

function player(
  key: string,
  extra: ActionExtra<RoomPlayerAction> = {},
  kind: RoomActionKind = { category: 'player' },
): RoomPlayerAction {
  return {
    key,
    label: key,
    audience: 'participant',
    standing: 'available',
    state: ready,
    ...extra,
    ...kind,
  };
}

function host(
  key: string,
  extra: ActionExtra<RoomHostAction> = {},
  kind: RoomActionKind = { category: 'host' },
): RoomHostAction {
  return { key, label: key, icon: 'options-outline', state: ready, ...extra, ...kind };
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
        actions: [player('查看身份', {}, { category: 'resource' })],
        group: null,
      },
    });
    expect(buildRoomActionZone(onlyTools)).toEqual({ kind: 'absent' });
  });

  it('draws an awaited action as the primary key, optional game actions as secondary, tools out', () => {
    const zoneInput = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [
          player('查看身份', { standing: 'awaited' }, { category: 'resource' }),
          player('报名上警'),
          player('查看建议', {}, { category: 'resource' }),
        ],
        group: null,
      },
    });
    expect(keysOf(zoneInput)).toEqual(['player:查看身份:primary', 'player:报名上警:secondary']);
    expect([...listRoomZoneKeyIds(zoneInput)]).toEqual(['player:查看身份', 'player:报名上警']);
  });

  it('lays a pending group out flat under its label, weighing each action by its standing', () => {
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
          actions: [
            player('对3号用解药', { standing: 'awaited' }),
            player('不用技能', { standing: 'decline' }),
          ],
        },
      },
    });
    expect(choices(zoneInput).sections[0]?.title).toBe('女巫行动');
    expect(keysOf(zoneInput)).toEqual(['player:对3号用解药:primary', 'player:不用技能:secondary']);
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
          actions: [player('查看开枪状态', { standing: 'awaited' })],
          group: null,
        },
      }),
    );
    expect(titled.sections[0]?.title).toBe('猎人行动');
  });

  it('puts the host task under the viewer’s own actions, outstanding keys and escape secondary', () => {
    const zoneInput = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [player('查看身份', { standing: 'awaited' }, { category: 'resource' })],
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
      'host:start:secondary',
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
          actions: [player('不用技能', { standing: 'decline' })],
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

  it('fills only the choice primary and draws the destructive option as a danger entry', () => {
    const zoneInput = input({
      hostManagement: {
        task: { kind: 'choice', primaryKey: 'review', secondaryKeys: ['grant', 'restart'] },
        actions: [
          host('grant'),
          host('review'),
          host('restart', {}, { category: 'danger', confirmation: { title: '重新开始？' } }),
        ],
      },
    });
    expect(keysOf(zoneInput)).toEqual([
      'host:review:primary',
      'host:grant:secondary',
      'host:restart:danger-entry',
    ]);
  });

  it('steps the host primary down when the viewer has an awaited action of their own', () => {
    const zoneInput = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [player('去投票', { standing: 'awaited' })],
        group: null,
      },
      hostManagement: {
        task: { kind: 'action', actionKey: 'advance' },
        actions: [host('advance')],
      },
    });
    expect(keysOf(zoneInput)).toEqual(['player:去投票:primary', 'host:advance:secondary']);
  });

  it.each([
    ['awaited', 'primary'],
    ['decline', 'secondary'],
    ['available', 'secondary'],
  ] as const)('draws a %s player action as %s', (standing, role) => {
    const zoneInput = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [player('key', { standing })],
        group: null,
      },
    });
    expect(keysOf(zoneInput)).toEqual([`player:key:${role}`]);
  });

  it('draws a voted group as secondary keys only', () => {
    const zoneInput = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [],
        group: {
          key: 'wolf:1',
          label: '狼人行动',
          audience: 'participant',
          isPending: false,
          actions: [
            player('改投', { standing: 'available' }),
            player('放弃袭击', { standing: 'decline' }),
          ],
        },
      },
    });
    expect(keysOf(zoneInput)).toEqual(['player:改投:secondary', 'player:放弃袭击:secondary']);
  });

  it('replaces a host task that opens a group with its actions, the first one filled', () => {
    const zoneInput = input({
      hostManagement: {
        task: { kind: 'action', actionKey: 'last-night' },
        actions: [host('last-night'), host('deaths'), host('details')],
        group: { actionKey: 'last-night', actionKeys: ['deaths', 'details'] },
      },
    });
    expect(keysOf(zoneInput)).toEqual(['host:deaths:primary', 'host:details:secondary']);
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
        actions: [player('查验', { standing: 'awaited' })],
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
            player('vote', { standing: 'awaited' }),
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
    const referenceInGroup = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [],
        group: {
          key: 'g',
          label: '分组',
          audience: 'participant',
          isPending: true,
          actions: [player('a'), player('b', { standing: 'reference' })],
        },
      },
    });
    expect(() => buildRoomActionZone(referenceInGroup)).toThrow('holds a reference action');
    const emptyReason = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [player('a', { standing: 'awaited', state: { kind: 'blocked', reason: ' ' } })],
        group: null,
      },
    });
    expect(() => buildRoomActionZone(emptyReason)).toThrow('empty blocked reason');
  });

  describe('the round’s record (用户 2026-12-05)', () => {
    function zoneKeys(actions: readonly RoomPlayerAction[]) {
      return choices(
        input({ playerActions: { message: null, progress: null, actions, group: null } }),
      ).sections.flatMap((section) => section.keys);
    }

    it.each([
      ['a spectator', { isEnabled: true, onPress: press }],
      ['a reader who has read it', { isEnabled: true, onPress: press, isPending: false }],
    ] as const)('stands the review in the zone as a secondary key for %s', (_, entry) => {
      expect(zoneKeys([buildReviewBottomButton(entry)])).toMatchObject([
        {
          id: 'player:review',
          label: '本局复盘',
          role: 'secondary',
          state: { kind: 'ready' },
          opensDialog: true,
        },
      ]);
    });

    it('locks the daytime review a seat was not shown, with its reason, in the zone', () => {
      const locked = buildReviewBottomButton({
        isEnabled: false,
        disabledReason: '房主尚未向你开放复盘',
      });
      expect(zoneKeys([locked])).toMatchObject([
        {
          label: '本局复盘',
          role: 'secondary',
          state: { kind: 'blocked', reason: '房主尚未向你开放复盘' },
        },
      ]);
    });

    it('draws the unread review the game waits on as the primary key', () => {
      expect(
        zoneKeys([buildReviewBottomButton({ isEnabled: true, onPress: press, isPending: true })]),
      ).toMatchObject([{ label: '本局复盘', role: 'primary' }]);
    });

    it('stands the election’s details and the match record in the zone as secondary keys', () => {
      expect(
        zoneKeys([
          buildRoundRecordAction({
            key: 'sheriff-details',
            label: '警长详情',
            testID: 'sheriff-details-button',
            onPress: press,
          }),
          buildRoundRecordAction({
            key: 'history',
            label: '对局记录',
            testID: 'history-button',
            onPress: press,
          }),
        ]).map((key) => `${key.label}:${key.role}`),
      ).toEqual(['警长详情:secondary', '对局记录:secondary']);
    });

    it('sets the record apart as the last section, under the step and the host task', () => {
      const zone = choices(
        input({
          step: { title: '女巫行动', portrait: null },
          playerActions: {
            message: null,
            progress: null,
            actions: [
              buildRoundRecordAction({
                key: 'sheriff-details',
                label: '警长详情',
                testID: 'sheriff-details-button',
                onPress: press,
              }),
              player('解药', { standing: 'awaited' }),
            ],
            group: null,
          },
          hostManagement: {
            task: { kind: 'message', text: '请推进', escapeActionKey: 'cancel' },
            pendingActionKeys: ['start'],
            actions: [host('cancel'), host('start')],
          },
        }),
      );
      expect(zone.sections.map((section) => section.owner)).toEqual([
        'player',
        'host',
        'reference',
      ]);
      expect(zone.sections[0]?.keys.map((key) => key.label)).toEqual(['解药']);
      expect(zone.sections[2]).toMatchObject({ title: null, portrait: null });
      expect(zone.sections[2]?.keys.map((key) => `${key.label}:${key.role}`)).toEqual([
        '警长详情:secondary',
      ]);
    });

    it('hands the record back to the menu while the zone is hidden or held, keeping the rest', () => {
      const actions = [
        player('报名上警', { standing: 'awaited' }),
        buildReviewBottomButton({ isEnabled: true, onPress: press }),
        buildRoundRecordAction({
          key: 'history',
          label: '对局记录',
          testID: 'history-button',
          onPress: press,
        }),
      ];
      const playerActions = { message: null, progress: null, actions, group: null };
      expect([...listRoomZoneKeyIds(input({ playerActions }))]).toEqual([
        'player:报名上警',
        'player:review',
        'player:history',
      ]);
      expect([...listRoomZoneKeyIds(input({ playerActions, isHidden: true }))]).toEqual([
        'player:报名上警',
      ]);
    });
  });
});
