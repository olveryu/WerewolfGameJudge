import { buildReviewBottomButton } from '@/features/room/review/roomReviewActions';
import { TESTIDS } from '@/testids';

import { hostMovesTask } from '../hostManagementActions';
import type { RoomAction, RoomActionKind, RoomHostAction, RoomPlayerAction } from '../RoomAction';
import { listRoomZoneKeyIds, type RoomActionZoneInput } from '../RoomActionZone';
import {
  buildGuideAction,
  buildStrategyAction,
  listRoomDirectoryEntries,
  type RoomEntryMoment,
  selectRoomEntryLookups,
} from '../roomDirectoryActions';
import {
  buildRoomMenu,
  isRoomMenuEmpty,
  MENU_COLUMNS,
  menuSectionSpan,
  type RoomMenuInput,
  type RoomMenuRow,
  type RoomMenuSection,
} from '../RoomMenu';
import { buildViewIdentityButton } from '../RoomPlayerActions';
import { buildRoundRecordAction } from '../roundRecordAction';

const press = vi.fn();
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

/** The viewer's identity card as production builds it: always with its lookup slot. */
function identityCard(standing: 'awaited' | 'available'): RoomPlayerAction {
  return buildViewIdentityButton(
    { label: '查看身份', onPress: press },
    {
      key: '查看身份',
      audience: 'participant',
      standing,
      cellLabel: '查看身份',
      cellDetail: null,
    },
  );
}

function entry(key: string): RoomAction {
  return { key, label: key, category: 'resource', press: open };
}

const GUIDE = buildGuideAction({ testID: 'guide', onPress: press });
const STRATEGY = buildStrategyAction({ onPress: press });

/**
 * Builds the menu the way the shell does: from the zone's own key ids, with the room's own entries
 * of this moment in the zone (`moment` defaults to the dealt round).
 */
function menuOf(
  overrides: Partial<RoomMenuInput> = {},
  zone: Pick<RoomActionZoneInput, 'isHidden' | 'interaction'> & {
    readonly moment?: RoomEntryMoment;
  } = {
    isHidden: false,
    interaction: null,
  },
) {
  const base = {
    playerActions: { message: null, progress: null, actions: [], group: null },
    hostManagement: null,
    directory: { main: [], guide: GUIDE, strategy: null, manual: [], openConfiguration: null },
    share: { isAllowed: false, reason: null },
    ...overrides,
  } satisfies Omit<RoomMenuInput, 'zoneKeyIds'>;
  const zoneInput: RoomActionZoneInput = {
    gameType: 'werewolf',
    phase: 'playing',
    stepId: null,
    isHidden: zone.isHidden,
    playerActions: base.playerActions,
    hostManagement: base.hostManagement,
    interaction: zone.interaction,
    step: null,
    seatHint: null,
    roomLookups: selectRoomEntryLookups(
      listRoomDirectoryEntries(base.directory),
      zone.moment ?? 'round',
    ),
  };
  return buildRoomMenu({ ...base, zoneKeyIds: listRoomZoneKeyIds(zoneInput) });
}

function outline(menu: ReturnType<typeof buildRoomMenu>) {
  return menu.sections.map(
    (section) =>
      `${section.id}: ${section.groups
        .map((group) => `${group.title ?? '-'}[${group.rows.map((row) => row.label).join(',')}]`)
        .join(' ')}`,
  );
}

describe('buildRoomMenu', () => {
  it('is empty when the room offers nothing outside the zone', () => {
    expect(
      isRoomMenuEmpty(menuOf({}, { isHidden: false, interaction: null, moment: 'lobby' })),
    ).toBe(true);
  });

  it('leaves the guide and the strategy to the lookup bar before the round deals, and heads the manual with them after', () => {
    const directory = {
      main: [],
      guide: GUIDE,
      strategy: STRATEGY,
      manual: [entry('笔记')],
      openConfiguration: null,
    };
    const lobby = { isHidden: false, interaction: null, moment: 'lobby' } as const;
    expect(outline(menuOf({ directory }, lobby))).toEqual(['manual: -[笔记]']);
    expect(outline(menuOf({ directory }))).toEqual(['manual: -[玩法,攻略,笔记]']);
    // Narration hides the zone, yet the zone still owns them: the menu never lists them then.
    expect(outline(menuOf({ directory }, { ...lobby, isHidden: true }))).toEqual([
      'manual: -[笔记]',
    ]);
  });

  it('leaves the configuration to the lookup bar once the round has dealt, except on a stage', () => {
    const directory = {
      main: [entry('建议板子')],
      guide: GUIDE,
      strategy: null,
      manual: [],
      openConfiguration: press,
    };
    expect(outline(menuOf({ directory }))).toEqual(['round: -[建议板子]', 'manual: -[玩法]']);
    // Narration hides the zone with the configuration in it: the menu does not list it either.
    expect(outline(menuOf({ directory }, { isHidden: true, interaction: null }))).toEqual([
      'round: -[建议板子]',
      'manual: -[玩法]',
    ]);
    // A stage has no zone: the configuration closes the round section, as the menu's row.
    const stage = menuOf({ directory }, { isHidden: true, interaction: null, moment: 'stage' });
    expect(outline(stage)).toEqual(['round: -[建议板子,本局配置]', 'manual: -[玩法]']);
    const rows = stage.sections.flatMap((section) => section.groups.flatMap((group) => group.rows));
    expect(rows.find((row) => row.label === '本局配置')?.testID).toBe(
      TESTIDS.roomConfigurationButton,
    );
  });

  it('orders the sections and keeps the round’s own queries first among its entries', () => {
    const menu = menuOf({
      playerActions: {
        message: null,
        progress: null,
        actions: [player('查看建议', {}, { category: 'resource' })],
        group: null,
      },
      directory: {
        main: [entry('建议板子')],
        guide: GUIDE,
        strategy: STRATEGY,
        manual: [],
        openConfiguration: press,
      },
      share: { isAllowed: true, execute: press },
      hostManagement: {
        task: null,
        actions: [
          host('音乐设置'),
          host('重新开始', {}, { category: 'danger', confirmation: { title: '重新开始？' } }),
        ],
      },
    });
    expect(outline(menu)).toEqual([
      'round: -[查看建议,建议板子]',
      'manual: -[玩法,攻略]',
      'room: -[分享房间]',
      'host: -[音乐设置]',
      'danger: -[重新开始]',
    ]);
  });

  it('leaves out every action the zone holds', () => {
    const menu = menuOf({
      playerActions: {
        message: null,
        progress: null,
        actions: [identityCard('awaited'), player('报名上警')],
        group: null,
      },
      hostManagement: {
        task: hostMovesTask([
          { actionKey: 'review', standing: 'awaited' },
          { actionKey: 'restart', standing: 'available' },
        ]),
        actions: [
          host('review'),
          host('restart', {}, { category: 'danger', confirmation: { title: '重新开始？' } }),
          host('音乐设置'),
        ],
      },
    });
    expect(outline(menu)).toEqual(['manual: -[玩法]', 'host: -[音乐设置]']);
  });

  it('lays a host group out under its entry’s label instead of a second level', () => {
    const menu = menuOf({
      hostManagement: {
        task: null,
        actions: [host('昨夜信息'), host('昨夜死讯'), host('完整信息'), host('授权')],
        group: { actionKey: '昨夜信息', actionKeys: ['昨夜死讯', '完整信息'] },
      },
    });
    expect(outline(menu)).toEqual(['manual: -[玩法]', 'host: -[授权] 昨夜信息[昨夜死讯,完整信息]']);
  });

  describe('the round’s record (用户 2026-12-05)', () => {
    const recordActions = {
      message: null,
      progress: null,
      actions: [
        identityCard('available'),
        buildReviewBottomButton({ isEnabled: true, onPress: press }),
        buildRoundRecordAction({
          key: 'sheriff-details',
          label: '警长详情',
          testID: 'sheriff-details-button',
          hasSettledRecord: true,
          onPress: press,
        }),
      ],
      group: null,
    } as const;
    const manual = {
      main: [],
      guide: GUIDE,
      strategy: STRATEGY,
      manual: [entry('笔记')],
      openConfiguration: null,
    };

    it('leaves the identity card, the review and the election’s details to the lookup bar', () => {
      const menu = menuOf({ playerActions: recordActions, directory: manual });
      expect(outline(menu)).toEqual(['manual: -[玩法,攻略,笔记]']);
    });

    it.each([
      ['narration hides the zone', { isHidden: true, interaction: null }],
      [
        'an interaction holds the zone',
        {
          isHidden: false,
          interaction: {
            kind: 'selecting',
            portrait: null,
            context: null,
            title: '选择刺杀目标',
            confirmLabel: '确认',
            canConfirm: false,
            onConfirm: press,
            onCancel: null,
          },
        },
      ],
    ] as const)('never carries a lookup while %s (design §4.3)', (_, zone) => {
      const menu = menuOf({ playerActions: recordActions, directory: manual }, zone);
      expect(outline(menu)).toEqual(['manual: -[玩法,攻略,笔记]']);
    });

    it('leaves a record not yet settled out of the menu too', () => {
      const unsettled = {
        ...recordActions,
        actions: [
          buildRoundRecordAction({
            key: 'history',
            label: '对局记录',
            testID: 'history-button',
            hasSettledRecord: false,
            onPress: press,
          }),
        ],
      };
      const menu = menuOf({ playerActions: unsettled, directory: manual });
      expect(outline(menu)).toEqual(['manual: -[玩法,攻略,笔记]']);
    });
  });
});

describe('the danger section is always last (docs/room-action-zone-design.md §4.2)', () => {
  const danger = { category: 'danger', confirmation: { title: '危险？' } } as const;
  // Every combination of what can sit in the menu: a player danger row, a host danger row, a
  // host group, safe rows of every section. Wherever a danger section exists, it is the last.
  const inputs = [true, false].flatMap((playerDanger) =>
    [true, false].flatMap((hostDanger) =>
      [true, false].flatMap((grouped) =>
        [true, false].map((shareable) => ({ playerDanger, hostDanger, grouped, shareable })),
      ),
    ),
  );
  it.each(inputs)('%o', ({ playerDanger, hostDanger, grouped, shareable }) => {
    const menu = menuOf(
      {
        playerActions: {
          message: null,
          progress: null,
          actions: playerDanger ? [player('退出', {}, danger)] : [],
          group: null,
        },
        directory: {
          main: [entry('建议板子')],
          guide: GUIDE,
          strategy: STRATEGY,
          manual: [entry('笔记')],
          openConfiguration: null,
        },
        share: shareable ? { isAllowed: true, execute: press } : { isAllowed: false, reason: null },
        hostManagement: {
          task: null,
          actions: [
            ...(hostDanger ? [host('清空座位', {}, danger)] : []),
            host('昨夜信息'),
            host('昨夜死讯'),
            host('音乐设置'),
          ],
          ...(grouped ? { group: { actionKey: '昨夜信息', actionKeys: ['昨夜死讯'] } } : {}),
        },
      },
      { isHidden: false, interaction: null, moment: 'lobby' },
    );
    const ids = menu.sections.map((section) => section.id);
    expect(ids.includes('danger')).toBe(playerDanger || hostDanger);
    if (ids.includes('danger')) expect(ids.at(-1)).toBe('danger');
    expect(ids.indexOf('danger')).toBe(ids.lastIndexOf('danger'));
  });
});

describe('menuSectionSpan', () => {
  const tile = (label: string): RoomMenuRow => ({
    id: label,
    label,
    icon: 'book-outline',
    press: open,
    opensDialog: true,
    confirmation: null,
    testID: undefined,
  });
  const tiles = (count: number) => Array.from({ length: count }, (_, index) => tile(`${index}`));
  const safe = (groups: RoomMenuSection['groups']): RoomMenuSection => ({
    id: 'manual',
    title: '手册',
    groups,
  });

  it('takes as many columns as the section has tiles, up to a whole row', () => {
    expect(MENU_COLUMNS).toBe(3);
    expect(menuSectionSpan(safe([{ title: null, rows: tiles(1) }]))).toBe(1);
    expect(menuSectionSpan(safe([{ title: null, rows: tiles(2) }]))).toBe(2);
    expect(menuSectionSpan(safe([{ title: null, rows: tiles(3) }]))).toBe(3);
    expect(menuSectionSpan(safe([{ title: null, rows: tiles(5) }]))).toBe(MENU_COLUMNS);
  });

  it('takes the whole row for a titled sub-group, which needs its heading across the row', () => {
    expect(menuSectionSpan(safe([{ title: '昨夜信息', rows: tiles(1) }]))).toBe(MENU_COLUMNS);
    expect(
      menuSectionSpan(
        safe([
          { title: null, rows: tiles(1) },
          { title: '昨夜信息', rows: tiles(1) },
        ]),
      ),
    ).toBe(MENU_COLUMNS);
  });

  it('fails fast for the danger section, which is never a tile section', () => {
    expect(() =>
      menuSectionSpan({ id: 'danger', title: null, groups: [{ title: null, rows: tiles(1) }] }),
    ).toThrow('[FAIL-FAST]');
  });
});
