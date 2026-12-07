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
import { buildRoomMenu, isRoomMenuEmpty, type RoomMenuInput } from '../RoomMenu';
import { buildViewIdentityButton } from '../RoomPlayerActions';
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

/** The viewer's identity card as production builds it: always with its lookup slot. */
function identityCard(standing: 'awaited' | 'available'): RoomPlayerAction {
  return buildViewIdentityButton(
    { label: '查看身份', onPress: press },
    {
      key: '查看身份',
      audience: 'participant',
      isSubmitting: false,
      standing,
      cellLabel: '查看身份',
      cellDetail: null,
    },
  );
}

function entry(key: string): RoomAction {
  return { key, label: key, category: 'resource', state: ready };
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
    isSubmitting: false,
    pendingActionKey: null,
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
    isSubmitting: base.isSubmitting,
    pendingActionKey: base.pendingActionKey,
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
    const rows = menu.sections.flatMap((section) => section.groups.flatMap((group) => group.rows));
    expect(rows.find((row) => row.label === '重新开始')?.tone).toBe('danger');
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
