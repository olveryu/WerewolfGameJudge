import { TESTIDS } from '@/testids';

import type { RoomAction, RoomActionKind, RoomHostAction, RoomPlayerAction } from '../RoomAction';
import { listRoomZoneKeyIds, type RoomActionZoneInput } from '../RoomActionZone';
import { buildRoomMenu, isRoomMenuEmpty, type RoomMenuInput } from '../RoomMenu';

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

function entry(key: string): RoomAction {
  return { key, label: key, category: 'resource', state: ready };
}

/** Builds the menu the way the shell does: from the zone's own key ids. */
function menuOf(overrides: Partial<RoomMenuInput> = {}) {
  const base = {
    isSubmitting: false,
    pendingActionKey: null,
    playerActions: { message: null, progress: null, actions: [], group: null },
    hostManagement: null,
    directory: { main: [], manual: [], openConfiguration: null },
    share: { isAllowed: false, reason: null },
    ...overrides,
  } satisfies Omit<RoomMenuInput, 'zoneKeyIds'>;
  const zoneInput: RoomActionZoneInput = {
    gameType: 'werewolf',
    phase: 'playing',
    stepId: null,
    isHidden: false,
    isSubmitting: base.isSubmitting,
    pendingActionKey: base.pendingActionKey,
    playerActions: base.playerActions,
    hostManagement: base.hostManagement,
    interaction: null,
    step: null,
    seatHint: null,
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
    expect(isRoomMenuEmpty(menuOf())).toBe(true);
  });

  it('orders the sections and keeps identity first among the round’s entries', () => {
    const menu = menuOf({
      playerActions: {
        message: null,
        progress: null,
        actions: [
          player('查看身份', {}, { category: 'resource' }),
          player('警长详情', {}, { category: 'resource' }),
        ],
        group: null,
      },
      directory: {
        main: [entry('对局记录')],
        manual: [entry('玩法'), entry('攻略')],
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
      'round: -[查看身份,警长详情,对局记录,本局配置]',
      'manual: -[玩法,攻略]',
      'room: -[分享房间]',
      'host: -[音乐设置]',
      'danger: -[重新开始]',
    ]);
    const rows = menu.sections.flatMap((section) => section.groups.flatMap((group) => group.rows));
    expect(rows.find((row) => row.label === '本局配置')?.testID).toBe(
      TESTIDS.roomConfigurationButton,
    );
    expect(rows.find((row) => row.label === '重新开始')?.tone).toBe('danger');
  });

  it('leaves out every action the zone holds', () => {
    const menu = menuOf({
      playerActions: {
        message: null,
        progress: null,
        actions: [
          player('查看身份', { standing: 'awaited' }, { category: 'resource' }),
          player('报名上警'),
        ],
        group: null,
      },
      hostManagement: {
        task: { kind: 'choice', primaryKey: 'review', secondaryKeys: ['restart'] },
        actions: [
          host('review'),
          host('restart', {}, { category: 'danger', confirmation: { title: '重新开始？' } }),
          host('音乐设置'),
        ],
      },
    });
    expect(outline(menu)).toEqual(['host: -[音乐设置]']);
  });

  it('lays a host group out under its entry’s label instead of a second level', () => {
    const menu = menuOf({
      hostManagement: {
        task: null,
        actions: [host('昨夜信息'), host('昨夜死讯'), host('完整信息'), host('授权')],
        group: { actionKey: '昨夜信息', actionKeys: ['昨夜死讯', '完整信息'] },
      },
    });
    expect(outline(menu)).toEqual(['host: -[授权] 昨夜信息[昨夜死讯,完整信息]']);
  });
});
