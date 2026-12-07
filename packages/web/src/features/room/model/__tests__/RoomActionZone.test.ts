import { buildReviewBottomButton } from '@/features/room/review/roomReviewActions';
import { roomKeyState } from '@/test-utils/keyGroup';

import { hostActionTask, hostMovesTask } from '../hostManagementActions';
import {
  COMMAND_IN_FLIGHT_REASON,
  type RoomActionKind,
  type RoomHostAction,
  type RoomPlayerAction,
} from '../RoomAction';
import {
  arrangeZoneRows,
  buildRoomActionZone,
  listRoomZoneKeyIds,
  type RoomActionZoneInput,
  type RoomZoneInteraction,
} from '../RoomActionZone';
import {
  buildGuideAction,
  buildStrategyAction,
  CONFIGURATION_KEY_ID,
  GUIDE_KEY_ID,
  listRoomDirectoryEntries,
  type RoomDirectoryEntry,
  type RoomEntryMoment,
  selectRoomEntryLookups,
  STRATEGY_KEY_ID,
} from '../roomDirectoryActions';
import type { LookupCellLabel } from '../roomLookupSlot';
import { buildViewIdentityButton } from '../RoomPlayerActions';
import { buildRoundRecordAction, buildRoundRecordHostAction } from '../roundRecordAction';

const press = vi.fn();
const ready = { kind: 'ready', onPress: press } as const;
const open = { kind: 'open', onPress: press } as const;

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
    press: open,
    ...extra,
    ...kind,
  };
}

function host(
  key: string,
  extra: ActionExtra<RoomHostAction> = {},
  kind: RoomActionKind = { category: 'host' },
): RoomHostAction {
  return { key, label: key, icon: 'options-outline', press: open, ...extra, ...kind };
}

/** An identity card whose full label is its key; its cell shows 查看身份. */
function identity(key: string, standing: 'awaited' | 'available' = 'available'): RoomPlayerAction {
  return buildViewIdentityButton(
    { label: key, onPress: press, asksFirst: false },
    {
      key,
      audience: 'participant',
      standing,
      cellLabel: '查看身份',
      cellDetail: null,
    },
  );
}

function input(overrides: Partial<RoomActionZoneInput> = {}): RoomActionZoneInput {
  return {
    gameType: 'werewolf',
    phase: 'playing',
    stepId: null,
    isHidden: false,
    playerActions: { message: null, progress: null, actions: [], group: null },
    hostManagement: null,
    interaction: null,
    step: null,
    seatHint: null,
    roomLookups: [],
    ...overrides,
  };
}

/** The room's own entries the shell gives the zone at `moment`: guide, strategy, configuration. */
function roomEntriesAt(moment: RoomEntryMoment): readonly RoomDirectoryEntry[] {
  return selectRoomEntryLookups(
    listRoomDirectoryEntries({
      main: [],
      guide: buildGuideAction({ testID: 'guide-button', onPress: press }),
      strategy: buildStrategyAction({ onPress: press }),
      manual: [],
      openConfiguration: press,
    }),
    moment,
  );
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

  it('weighs each host move by its own standing and draws the destructive one as a danger entry', () => {
    const zoneInput = input({
      hostManagement: {
        task: hostMovesTask([
          { actionKey: 'restart', standing: 'available' },
          { actionKey: 'grant', standing: 'awaited' },
          { actionKey: 'reset', standing: 'available' },
        ]),
        actions: [
          host('grant'),
          host('restart'),
          host('reset', {}, { category: 'danger', confirmation: { title: '重新开始？' } }),
        ],
      },
    });
    expect(keysOf(zoneInput)).toEqual([
      'host:restart:secondary',
      'host:grant:primary',
      'host:reset:danger-entry',
    ]);
  });

  it('keeps a lone available host move secondary: one key fills its row, it is not promoted', () => {
    const zoneInput = input({
      hostManagement: {
        task: hostMovesTask([{ actionKey: 'restart', standing: 'available' }]),
        actions: [host('restart')],
      },
    });
    expect(keysOf(zoneInput)).toEqual(['host:restart:secondary']);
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
        task: hostActionTask('advance'),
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
        task: hostActionTask('last-night'),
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
      acknowledgeKey: { onClick: press },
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
    expect(buildRoomActionZone(withActions)).toEqual({
      kind: 'interaction',
      interaction,
      lookups: [],
    });
    expect(buildRoomActionZone({ ...withActions, isHidden: true })).toEqual({ kind: 'absent' });
  });

  it('passes each key press through: the room group resolves it where the key is drawn', () => {
    // A room command `vote` is in flight. The zone keeps each key's declared press; resolved
    // against the room's group, `vote` is busy, `skip` held, and an open key stays ready.
    const flight = { inFlight: true, pendingKey: 'vote' };
    const command = (key: string) =>
      ({ kind: 'submit', submit: { key, label: key, action: () => Promise.resolve() } }) as const;
    const zone = choices(
      input({
        playerActions: {
          message: null,
          progress: null,
          actions: [
            player('vote', { standing: 'awaited', press: command('vote') }),
            player('skip', { press: command('skip') }),
            player('look', { press: open }),
          ],
          group: null,
        },
      }),
    );
    expect(zone.sections[0]?.keys.map((key) => roomKeyState(key, flight))).toEqual([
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
    const lookupInGroup = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [],
        group: {
          key: 'g',
          label: '分组',
          audience: 'participant',
          isPending: true,
          actions: [player('a'), identity('b')],
        },
      },
    });
    expect(() => buildRoomActionZone(lookupInGroup)).toThrow('holds a lookup action');
    const emptyReason = input({
      playerActions: {
        message: null,
        progress: null,
        actions: [player('a', { standing: 'awaited', press: { kind: 'blocked', reason: ' ' } })],
        group: null,
      },
    });
    expect(() => buildRoomActionZone(emptyReason)).toThrow('empty blocked reason');
  });

  describe('the lookup bar (design §4.3, A8)', () => {
    const review = (isEnabled = true) =>
      isEnabled
        ? buildReviewBottomButton({ isEnabled: true, onPress: press })
        : buildReviewBottomButton({ isEnabled: false, disabledReason: '房主尚未向你开放复盘' });
    const record = <L extends string>(
      key: string,
      label: L & LookupCellLabel<L>,
      hasSettledRecord: boolean,
    ) =>
      buildRoundRecordAction<L>({
        key,
        label,
        testID: `${key}-button`,
        hasSettledRecord,
        onPress: press,
      });
    const lastNight = (hasSettledRecord: boolean) =>
      buildRoundRecordHostAction({
        key: 'last-night',
        label: hasSettledRecord ? '昨夜信息' : '查看昨夜信息',
        cellLabel: '昨夜信息',
        icon: 'moon-outline',
        testID: 'last-night-button',
        confirmation: { title: '查看昨夜信息？' },
        hasSettledRecord,
        press: { kind: 'open', onPress: press },
      });

    function lookupsOf(zoneInput: RoomActionZoneInput) {
      const zone = buildRoomActionZone(zoneInput);
      if (zone.kind === 'absent') throw new Error('Expected a zone');
      return zone.lookups.map((key) => `${key.slot}:${key.label}`);
    }

    function playersOf(actions: readonly RoomPlayerAction[]) {
      return { message: null, progress: null, actions, group: null };
    }

    // Contract 1: a key's place follows its slot, never the game — identity → record → review.
    it('orders the cells by slot whatever the declaration order, and keeps them out of the step', () => {
      const zoneInput = input({
        playerActions: playersOf([
          review(),
          player('报名上警'),
          record('sheriff-details', '警长详情', true),
          identity('view-identity'),
        ]),
      });
      expect(lookupsOf(zoneInput)).toEqual([
        'identity:查看身份',
        'record:警长详情',
        'review:本局复盘',
      ]);
      expect(keysOf(zoneInput)).toEqual(['player:报名上警:secondary']);
    });

    // Before the round deals the guide and the board's strategy are lookups, cells drawn like every
    // other cell (ghost); once it has dealt the configuration is, in the last cell.
    it('holds the room’s own entries of the moment the shell passes them in', () => {
      const lobby = input({
        roomLookups: roomEntriesAt('lobby'),
        playerActions: playersOf([player('入座')]),
      });
      expect(lookupsOf(lobby)).toEqual(['guide:玩法', 'strategy:攻略']);
      expect(keysOf(lobby)).toEqual(['player:入座:secondary']);
      expect([...listRoomZoneKeyIds(lobby)]).toEqual(
        expect.arrayContaining([GUIDE_KEY_ID, STRATEGY_KEY_ID]),
      );
      expect([...listRoomZoneKeyIds(lobby)]).not.toContain(CONFIGURATION_KEY_ID);
      // Alone, the guide still makes a zone: the bar is all there is to show.
      expect(lookupsOf(input({ roomLookups: roomEntriesAt('lobby').slice(0, 1) }))).toEqual([
        'guide:玩法',
      ]);
      // Dealt: the configuration follows the round's own cells whatever the declaration order.
      const dealt = input({
        roomLookups: roomEntriesAt('round'),
        playerActions: playersOf([review(), identity('view-identity')]),
      });
      expect(lookupsOf(dealt)).toEqual([
        'identity:查看身份',
        'review:本局复盘',
        'configuration:本局配置',
      ]);
      expect([...listRoomZoneKeyIds(dealt)]).toContain(CONFIGURATION_KEY_ID);
      expect([...listRoomZoneKeyIds(dealt)]).not.toContain(GUIDE_KEY_ID);
      // A stage: the shell passes none, so the zone neither shows nor owns them.
      expect(roomEntriesAt('stage')).toEqual([]);
    });

    // Contract 2: awaited always stands in the upper tier, slot or not.
    it('shows each cell’s short label and reads out its detail after it as its name', () => {
      // A cell shows its slot's label of at most four characters (LookupCellLabel); the seat a
      // takeover names follows that label in the cell's accessible name (WCAG 2.5.3 Label in Name).
      const zone = buildRoomActionZone(
        input({
          playerActions: playersOf([
            buildViewIdentityButton(
              { label: '查看12号词卡', onPress: press },
              {
                key: 'card',
                audience: 'participant',
                standing: 'available',
                cellLabel: '查看词卡',
                cellDetail: '12号',
              },
            ),
            review(),
          ]),
        }),
      );
      if (zone.kind === 'absent') throw new Error('Expected a zone');
      expect(zone.lookups.map(({ label, accessibleLabel }) => [label, accessibleLabel])).toEqual([
        ['查看词卡', '查看词卡（12号）'],
        ['本局复盘', null],
      ]);
      expect(zone.lookups.every(({ label }) => Array.from(label).length <= 4)).toBe(true);
    });

    it('stands an awaited identity card in the step as its filled key, not in the bar', () => {
      const zoneInput = input({
        playerActions: playersOf([identity('view-identity', 'awaited')]),
      });
      expect(keysOf(zoneInput)).toEqual(['player:view-identity:primary']);
      expect(lookupsOf(zoneInput)).toEqual([]);
    });

    // Contract 4: no settled record, no record key (each game's own declaration).
    it('leaves the record cell out until the round has a settled record, without holding a place', () => {
      const unsettled = input({
        playerActions: playersOf([identity('view-identity'), record('history', '对局记录', false)]),
      });
      expect(lookupsOf(unsettled)).toEqual(['identity:查看身份']);
      const settled = input({
        playerActions: playersOf([identity('view-identity'), record('history', '对局记录', true)]),
      });
      expect(lookupsOf(settled)).toEqual(['identity:查看身份', 'record:对局记录']);
    });

    // Contract 5: the review lives only in the bar; a locked one keeps its reason.
    it('locks the review a seat was not shown, keeping its reason, in the bar', () => {
      const zone = buildRoomActionZone(input({ playerActions: playersOf([review(false)]) }));
      if (zone.kind !== 'choices') throw new Error('Expected choices');
      expect(zone.sections).toEqual([]);
      expect(zone.lookups).toMatchObject([
        {
          id: 'player:review',
          slot: 'review',
          press: { kind: 'blocked', reason: '房主尚未向你开放复盘' },
          opensDialog: true,
        },
      ]);
    });

    // Contract 6: the host's read 昨夜信息 is the host's record cell, before the table's record.
    it('stands the host’s read last-night info in the record cell, first, up to five cells', () => {
      const zoneInput = input({
        playerActions: playersOf([
          identity('view-identity'),
          record('sheriff-details', '警长详情', true),
          review(),
        ]),
        hostManagement: {
          task: hostMovesTask([{ actionKey: 'restart', standing: 'available' }]),
          actions: [host('restart'), lastNight(true)],
        },
        roomLookups: roomEntriesAt('round'),
      });
      expect(lookupsOf(zoneInput)).toEqual([
        'identity:查看身份',
        'record:昨夜信息',
        'record:警长详情',
        'review:本局复盘',
        'configuration:本局配置',
      ]);
    });

    it('keeps the unread last-night info as this step’s move, out of the bar', () => {
      const zoneInput = input({
        hostManagement: {
          task: hostActionTask('last-night'),
          actions: [lastNight(false)],
        },
      });
      expect(keysOf(zoneInput)).toEqual(['host:查看昨夜信息:primary']);
      expect(lookupsOf(zoneInput)).toEqual([]);
    });

    // Contract 7: an interaction replaces the step only; narration hides everything.
    it('keeps the bar beside an interaction and hides it with the zone while narration plays', () => {
      const interaction: RoomZoneInteraction = {
        kind: 'selecting',
        portrait: null,
        context: null,
        title: '选择刺杀目标',
        confirmLabel: '确认',
        canConfirm: false,
        onConfirm: press,
        onCancel: press,
      };
      const zoneInput = input({
        interaction,
        playerActions: playersOf([identity('view-identity')]),
      });
      expect(lookupsOf(zoneInput)).toEqual(['identity:查看身份']);
      expect(buildRoomActionZone({ ...zoneInput, isHidden: true })).toEqual({ kind: 'absent' });
    });

    // Contract 8: the zone owns every lookup, shown or not, so the menu never lists one.
    it('owns every lookup, a hidden zone’s and an unsettled record’s too', () => {
      const playerActions = playersOf([
        player('报名上警', { standing: 'awaited' }),
        review(),
        record('history', '对局记录', false),
      ]);
      const owned = ['player:报名上警', 'player:review', 'player:history'];
      expect([...listRoomZoneKeyIds(input({ playerActions }))].sort()).toEqual(owned.sort());
      expect([...listRoomZoneKeyIds(input({ playerActions, isHidden: true }))].sort()).toEqual(
        owned.sort(),
      );
    });

    // Contract 9: broken declarations fail fast with the room scope.
    it('fails fast on a slot declared twice and a lookup without an icon', () => {
      expect(() =>
        buildRoomActionZone(
          input({ playerActions: playersOf([record('a', 'A', true), record('b', 'B', true)]) }),
        ),
      ).toThrow('Lookup bar declares a slot twice');
      // Checked before unsettled records drop out: a duplicate cannot hide until a record settles.
      expect(() =>
        buildRoomActionZone(
          input({ playerActions: playersOf([record('a', 'A', false), record('b', 'B', false)]) }),
        ),
      ).toThrow('Lookup bar declares a slot twice');
      // Only the record cell holds one per owner; a host review beside the table's is a duplicate.
      expect(() =>
        buildRoomActionZone(
          input({
            playerActions: playersOf([review()]),
            hostManagement: {
              task: null,
              actions: [{ ...host('host-review'), slot: review().slot }],
            },
          }),
        ),
      ).toThrow('Lookup bar declares a slot twice');
      expect(
        lookupsOf(
          input({
            playerActions: playersOf([
              identity('view-identity'),
              record('sheriff-details', '警长详情', true),
              review(),
            ]),
            hostManagement: { task: null, actions: [lastNight(true)] },
            roomLookups: roomEntriesAt('round'),
          }),
        ),
      ).toHaveLength(5);
      // A sixth cell cannot share the row: the bar fails fast instead of squeezing it in.
      expect(() =>
        buildRoomActionZone(
          input({
            playerActions: playersOf([
              identity('view-identity'),
              record('sheriff-details', '警长详情', true),
              review(),
            ]),
            hostManagement: { task: null, actions: [lastNight(true)] },
            roomLookups: [...roomEntriesAt('round'), ...roomEntriesAt('lobby').slice(0, 1)],
          }),
        ),
      ).toThrow('Lookup bar holds more than 5 cells');
      const { icon: _icon, ...iconless } = record('history', '对局记录', true);
      expect(() => buildRoomActionZone(input({ playerActions: playersOf([iconless]) }))).toThrow(
        'Lookup key has no icon',
      );
    });
  });
});

describe('arrangeZoneRows (design §4.3)', () => {
  const step = { kind: 'step', roleOf: (key: Weighed) => key.role } as const;
  interface Weighed {
    readonly label: string;
    readonly role: 'primary' | 'tonal' | 'secondary' | 'danger-entry';
  }
  const key = (label: string, role: Weighed['role']): Weighed => ({ label, role });
  const labels = (rows: readonly (readonly Weighed[])[]) =>
    rows.map((row) => row.map((item) => item.label));

  it('fills a row with one key', () => {
    expect(labels(arrangeZoneRows([key('重新开始', 'secondary')], step))).toEqual([['重新开始']]);
  });

  it('shares one row between two keys, the lighter on the left', () => {
    expect(
      labels(arrangeZoneRows([key('对2号用解药', 'primary'), key('不用技能', 'secondary')], step)),
    ).toEqual([['不用技能', '对2号用解药']]);
  });

  it('keeps declaration order within one weight: the main flow on the left', () => {
    expect(
      labels(
        arrangeZoneRows([key('授权查看复盘', 'secondary'), key('重新开始', 'secondary')], step),
      ),
    ).toEqual([['授权查看复盘', '重新开始']]);
  });

  it('puts the filled key alone on its row and pairs the rest, the last one alone filling its row', () => {
    expect(
      labels(
        arrangeZoneRows(
          [
            key('结束发言', 'primary'),
            key('自爆', 'danger-entry'),
            key('授权查看复盘', 'secondary'),
            key('报名上警', 'tonal'),
          ],
          step,
        ),
      ),
    ).toEqual([['结束发言'], ['自爆', '授权查看复盘'], ['报名上警']]);
  });

  it('lays the lookup bar out in one row by slot', () => {
    const lookup = {
      kind: 'lookup',
      slotOf: (item: { slot: 'identity' | 'record' | 'review' }) => item.slot,
    } as const;
    expect(
      arrangeZoneRows(
        [{ slot: 'review' }, { slot: 'identity' }, { slot: 'record' }] as const,
        lookup,
      ),
    ).toEqual([[{ slot: 'identity' }, { slot: 'record' }, { slot: 'review' }]]);
  });
});
