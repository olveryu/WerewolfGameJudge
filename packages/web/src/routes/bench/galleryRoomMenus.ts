/**
 * Room menus for the UI gallery's 菜单 block: every viewer and row state the menu draws, projected
 * by the room's own `buildRoomMenu` from action models carrying the labels, icons and reasons the
 * shared builders and adapters really give (hostManagementActions.ts, roomDirectoryActions.ts,
 * createWerewolfHostManagement.ts, toolboxRoomAdapter.ts). Sections, their order and sub-groups
 * therefore come from the model, so the screenshots pin the menu's states without a running room.
 */
import type { IoniconName } from '@/components/icons/IonIcon';
import { AUDIO_PLAYBACK_LOCK_REASON } from '@/features/room/model/audioPlaybackLock';
import {
  buildClearSeatsAction,
  buildCommandHostAction,
  buildEnabledHostAction,
  buildMarkBotsViewedAction,
  buildMusicSettingsAction,
  buildResetToLobbyAction,
  buildRoomConfigAction,
} from '@/features/room/model/hostManagementActions';
import type {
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
  type RoomMenuEntryAction,
  type RoomMenuInput,
  type RoomMenuModel,
} from '@/features/room/model/RoomMenu';
import { TESTIDS } from '@/testids';

const noop = () => undefined;
const openPress: RoomKeyPress = { kind: 'open', onPress: noop };
const target = (id: string) => TESTIDS.uiGalleryTarget(`room-menu-${id}`);

/** A command that never answers: once confirmed, its key stays busy for the shot. */
const neverAnswers = () => new Promise<never>(noop);

/** A game's own open key (createWerewolfHostManagement.ts declares these privately). */
function openHost(
  key: string,
  label: string,
  icon: IoniconName,
  category: 'host' | 'resource',
): RoomHostAction {
  return buildEnabledHostAction({ key, label, icon, category, testID: target(key) }, noop);
}

function roundEntry(id: string, label: string, icon: IoniconName): RoomMenuEntryAction {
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
const NOTES: RoomMenuEntryAction = {
  key: 'notes',
  label: '笔记',
  icon: 'document-text-outline',
  press: openPress,
  category: 'resource',
  testID: target('notes'),
};

/** Locked while the night's voice plays, as every host key is (`audioPlaybackLock.ts`). */
const locked = { isEnabled: false, disabledReason: AUDIO_PLAYBACK_LOCK_REASON } as const;

/** 自爆结束竞选 as the werewolf host's sheriff election declares it (createWerewolfHostManagement.ts). */
const SELF_DESTRUCT: RoomHostAction = buildCommandHostAction(
  {
    key: 'sheriff-self-destruct',
    label: '自爆结束竞选',
    icon: 'warning-outline',
    category: 'danger',
    confirmation: { title: '自爆结束竞选？', tone: 'danger' },
  },
  neverAnswers,
);

/** 结束身份 as the party tool declares it (toolboxRoomAdapter.ts). */
const END_SESSION: RoomHostAction = buildCommandHostAction(
  {
    key: 'end-session',
    label: '结束身份',
    icon: 'stop-circle-outline',
    category: 'danger',
    confirmation: { title: '结束身份？', tone: 'danger', confirmLabel: '结束身份' },
  },
  neverAnswers,
);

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
  readonly main?: readonly RoomMenuEntryAction[];
  readonly viewer?: readonly RoomPlayerAction[];
  readonly strategy?: boolean;
  readonly manual?: readonly RoomMenuEntryAction[];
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
        buildRoomConfigAction({ onPress: noop }),
        buildMusicSettingsAction({ onPress: noop }),
        buildClearSeatsAction({ submit: neverAnswers }),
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
          openHost('mvp', '评选 MVP', 'trophy-outline', 'host'),
          openHost('last-night', '昨夜信息', 'moon-outline', 'host'),
          openHost('deaths', '查看昨夜死讯', 'moon-outline', 'resource'),
          openHost(
            'announcement',
            '查看警长竞选（白天）',
            'information-circle-outline',
            'resource',
          ),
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
        buildMarkBotsViewedAction({ submit: neverAnswers, viewedNoun: '身份' }),
        buildMusicSettingsAction({ onPress: noop, ...locked }),
        SELF_DESTRUCT,
        buildResetToLobbyAction({
          submit: neverAnswers,
          category: 'danger',
          confirmation: { title: '重新开始？', tone: 'danger' },
          ...locked,
        }),
      ]),
    }),
  },
  {
    // The party tool after dealing: the host's 结束身份.
    id: 'host-toolbox',
    menu: menu({
      moment: 'round',
      hostManagement: host([END_SESSION]),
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
