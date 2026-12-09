/**
 * Room menus for the UI gallery's 菜单 block: every viewer and row state the menu draws, projected
 * by the room's own `buildRoomMenu` from action models carrying the labels, icons and reasons the
 * shared builders and adapters really give (hostManagementActions.ts, roomDirectoryActions.ts,
 * createWerewolfHostManagement.ts, toolboxRoomAdapter.ts). Sections, their order and sub-groups
 * therefore come from the model, so the screenshots pin the menu's states without a running room.
 */
import type { IoniconName } from '@/components/icons/IonIcon';
import { AUDIO_PLAYBACK_LOCK_REASON } from '@/features/room/model/audioPlaybackLock';
import type {
  RoomAction,
  RoomHostAction,
  RoomKeyPress,
  RoomPlayerAction,
} from '@/features/room/model/RoomAction';
import {
  buildGuideAction,
  buildStrategyAction,
  listRoomDirectoryEntries,
  type RoomEntryMoment,
  selectRoomEntryLookups,
} from '@/features/room/model/roomDirectoryActions';
import type { RoomHostManagementModel } from '@/features/room/model/RoomHostManagement';
import {
  buildRoomMenu,
  type RoomMenuInput,
  type RoomMenuModel,
} from '@/features/room/model/RoomMenu';
import { TESTIDS } from '@/testids';

const noop = () => undefined;
const openPress: RoomKeyPress = { kind: 'open', onPress: noop };
const target = (id: string) => TESTIDS.uiGalleryTarget(`room-menu-${id}`);

function hostAction(
  id: string,
  label: string,
  icon: IoniconName,
  press: RoomKeyPress = openPress,
): RoomHostAction {
  return { key: id, label, icon, press, category: 'host', testID: target(id) };
}

function hostDanger(
  id: string,
  label: string,
  icon: IoniconName,
  press: RoomKeyPress = openPress,
): RoomHostAction {
  return {
    key: id,
    label,
    icon,
    press,
    category: 'danger',
    confirmation: { title: `${label}？`, tone: 'danger' },
    testID: target(id),
  };
}

function roundEntry(id: string, label: string, icon: IoniconName): RoomAction {
  return { key: id, label, icon, press: openPress, category: 'resource', testID: target(id) };
}

function viewerLookup(id: string, label: string): RoomPlayerAction {
  return {
    key: id,
    label,
    icon: 'eye-outline',
    press: openPress,
    category: 'resource',
    audience: 'participant',
    standing: 'available',
    testID: target(id),
  };
}

const GUIDE = buildGuideAction({ testID: target('guide'), onPress: noop });
const STRATEGY = buildStrategyAction({ onPress: noop });
const NOTES: RoomAction = {
  key: 'notes',
  label: '笔记',
  icon: 'document-text-outline',
  press: openPress,
  category: 'resource',
  testID: target('notes'),
};

/** A submit row whose command never answers: pressed once, it stays busy for the shot. */
const neverAnswered: RoomKeyPress = {
  kind: 'submit',
  submit: {
    key: 'gallery-room-menu-busy',
    label: '标记机器人已查看',
    action: () => new Promise<never>(noop),
  },
};

const locked: RoomKeyPress = { kind: 'blocked', reason: AUDIO_PLAYBACK_LOCK_REASON };

function host(
  actions: readonly RoomHostAction[],
  group?: RoomHostManagementModel['group'],
): RoomHostManagementModel {
  return { task: null, actions, ...(group === undefined ? {} : { group }) };
}

/**
 * A viewer's menu at a moment: the lookup bar holds the room's own entries of that moment
 * (`selectRoomEntryLookups`, as in the shell) and no game action stands in the zone.
 */
function menu(input: {
  readonly moment: RoomEntryMoment;
  readonly main?: readonly RoomAction[];
  readonly viewer?: readonly RoomPlayerAction[];
  readonly strategy?: boolean;
  readonly manual?: readonly RoomAction[];
  readonly openConfiguration?: () => void;
  readonly hostManagement?: RoomHostManagementModel;
  readonly share?: boolean;
}): RoomMenuModel {
  const directory: RoomMenuInput['directory'] = {
    main: input.main ?? [],
    guide: GUIDE,
    strategy: input.strategy === true ? STRATEGY : null,
    manual: input.manual ?? [],
    openConfiguration: input.openConfiguration ?? null,
  };
  const lookups = selectRoomEntryLookups(listRoomDirectoryEntries(directory), input.moment);
  const model: RoomMenuInput = {
    playerActions: { message: null, progress: null, actions: input.viewer ?? [], group: null },
    hostManagement: input.hostManagement ?? null,
    directory,
    share:
      input.share === true
        ? { isAllowed: true, execute: noop }
        : { isAllowed: false, reason: null },
    zoneKeyIds: new Set(lookups.map((entry) => entry.id)),
  };
  return buildRoomMenu(model);
}

export const GALLERY_ROOM_MENUS: readonly {
  readonly id: string;
  readonly menu: RoomMenuModel;
}[] = [
  {
    // The host before the round: small sections sharing lines, then the danger key.
    id: 'host-lobby',
    menu: menu({
      moment: 'lobby',
      main: [roundEntry('suggest', '我来建议', 'create-outline')],
      share: true,
      hostManagement: host([
        hostAction('settings', '房间设置', 'options-outline'),
        hostAction('music', '音乐设置', 'musical-notes-outline'),
        hostDanger('clear-seats', '清空座位', 'trash-outline'),
      ]),
    }),
  },
  {
    // The host at the end: a titled host sub-group, and no danger section (no danger rule).
    id: 'host-ended',
    menu: menu({
      moment: 'round',
      strategy: true,
      manual: [NOTES],
      hostManagement: host(
        [
          hostAction('mvp', '评选 MVP', 'trophy-outline'),
          hostAction('last-night', '昨夜信息', 'moon-outline'),
          hostAction('deaths', '查看昨夜死讯', 'moon-outline'),
          hostAction('announcement', '查看警长竞选（白天）', 'information-circle-outline'),
        ],
        { actionKey: 'last-night', actionKeys: ['deaths', 'announcement'] },
      ),
    }),
  },
  {
    // The host in the sheriff election: a busy row, a locked row with its reason, two danger keys.
    id: 'host-locked',
    menu: menu({
      moment: 'round',
      strategy: true,
      hostManagement: host([
        hostAction('bots-viewed', '标记机器人已查看', 'eye-outline', neverAnswered),
        hostAction('music-locked', '音乐设置', 'musical-notes-outline', locked),
        hostDanger('self-destruct', '自爆结束竞选', 'warning-outline'),
        hostDanger('restart', '重新开始', 'refresh-outline', locked),
      ]),
    }),
  },
  {
    // The party tool after dealing: the host's 结束身份.
    id: 'host-toolbox',
    menu: menu({
      moment: 'round',
      hostManagement: host([hostDanger('end-session', '结束身份', 'stop-circle-outline')]),
    }),
  },
  {
    // A seated player before the round: the board suggestions, the guide, sharing the room.
    id: 'player',
    menu: menu({
      moment: 'lobby',
      main: [roundEntry('suggest', '我来建议', 'create-outline')],
      viewer: [viewerLookup('suggestions', '查看建议 (2)')],
      share: true,
    }),
  },
  {
    // A spectator in a full-screen game: the round's configuration and the guide.
    id: 'spectator',
    menu: menu({
      moment: 'stage',
      openConfiguration: noop,
    }),
  },
];
