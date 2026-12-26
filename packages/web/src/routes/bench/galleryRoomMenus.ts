/**
 * Room menus for the UI gallery's room-menu page (`UiGalleryRoomMenus`, one per `?menu=` id):
 * every viewer and row state the menu draws, projected
 * by the room's own `buildRoomMenu`. The keys come from the shared builders
 * (hostManagementActions.ts, roomDirectoryActions.ts); the werewolf host's end-of-round keys are
 * built from room facts the gallery has no room for, so `openHost` stands in for them with their
 * labels, icons and categories. A game's own danger keys are not built here: the gallery is no
 * catalog and composes no game (contracts/architecture.contract.test.ts), so 结束身份 is shot in a
 * real party-tool room's menu and 自爆结束竞选 in a real werewolf room's action zone, where the
 * host meets it (e2e/visual/visual.spec.ts). Sections, their order and sub-groups come from the
 * model, so the screenshots pin the menu's states without a running room.
 */
import type { IoniconName } from '@/components/icons/IonIcon';
import { AUDIO_PLAYBACK_LOCK_REASON } from '@/features/room/model/audioPlaybackLock';
import {
  buildClearSeatsAction,
  buildEnabledHostAction,
  buildMarkBotsViewedAction,
  buildMusicSettingsAction,
  buildResetToLobbyAction,
  buildRoomConfigAction,
} from '@/features/room/model/hostManagementActions';
import type { RoomHostAction, RoomKeyPress } from '@/features/room/model/RoomAction';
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

/** An open key standing in for one the werewolf host builds from room facts (see the header). */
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

const GUIDE = buildGuideAction({ testID: target('guide'), onPress: noop });
const STRATEGY = buildStrategyAction({ onPress: noop });
const NOTES: RoomMenuEntryAction = {
  key: 'notes',
  label: '笔记',
  icon: 'document-text-outline',
  press: openPress,
  category: 'resource',
  testID: target('notes'),
  opensDialog: true,
};

/** Locked while the night's voice plays, as every host key is (`audioPlaybackLock.ts`). */
const locked = { isEnabled: false, disabledReason: AUDIO_PLAYBACK_LOCK_REASON } as const;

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
    playerActions: { message: null, progress: null, actions: [], group: null },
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

const GALLERY_ROOM_MENUS: readonly {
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
          openHost('last-night', '昨夜信息', 'moon-outline', 'resource'),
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
    // The host mid-round while the night's voice plays: a row that can go busy, a locked row with
    // its reason, and the locked danger key with its reason under it.
    id: 'host-locked',
    menu: menu({
      moment: 'round',
      strategy: true,
      hostManagement: host([
        buildMarkBotsViewedAction({ submit: neverAnswers, viewedNoun: '身份' }),
        buildMusicSettingsAction({ onPress: noop, ...locked }),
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
    // A seated player before the round: the board suggestions, the guide, sharing the room.
    id: 'player',
    menu: menu({
      moment: 'lobby',
      // WerewolfRoomScreen.tsx declares both in its lobby's `directory.main`, the editor first.
      main: [
        roundEntry('suggest', '我来建议', 'create-outline'),
        roundEntry('suggestions', '查看建议 (2)', 'eye-outline'),
      ],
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

export const GALLERY_MENU_IDS = GALLERY_ROOM_MENUS.map((entry) => entry.id);

/**
 * The gallery menu the page opens (`?menu=<id>`). A missing or unknown id is a broken link from
 * the visual gate, so it throws naming the id and the ids there are.
 */
export function selectGalleryRoomMenu(id: string | null): RoomMenuModel {
  const entry = GALLERY_ROOM_MENUS.find((candidate) => candidate.id === id);
  if (entry === undefined) {
    const known = GALLERY_MENU_IDS.join(', ');
    throw new Error(`[FAIL-FAST] UI gallery room menu: no menu "${id}" (?menu= one of: ${known})`);
  }
  return entry.menu;
}
