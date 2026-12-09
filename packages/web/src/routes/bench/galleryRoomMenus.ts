/**
 * Room menus for the UI gallery's 菜单 block: every viewer and row state the menu draws, built
 * from the labels, icons and reasons the shared builders and adapters really give
 * (hostManagementActions.ts, roomDirectoryActions.ts, RoomMenu.ts, createWerewolfHostManagement.ts,
 * toolboxRoomAdapter.ts), so the screenshots pin the menu's states without a running room.
 */
import type { IoniconName } from '@/components/icons/IonIcon';
import { AUDIO_PLAYBACK_LOCK_REASON } from '@/features/room/model/audioPlaybackLock';
import type { RoomKeyPress } from '@/features/room/model/RoomAction';
import type {
  RoomMenuGroup,
  RoomMenuModel,
  RoomMenuRow,
  RoomMenuSection,
} from '@/features/room/model/RoomMenu';
import { TESTIDS } from '@/testids';

const openPress: RoomKeyPress = { kind: 'open', onPress: () => undefined };

function row(
  id: string,
  label: string,
  icon: IoniconName,
  {
    press = openPress,
    tone = 'default',
    confirm = false,
  }: {
    readonly press?: RoomKeyPress;
    readonly tone?: 'default' | 'danger';
    readonly confirm?: boolean;
  } = {},
): RoomMenuRow {
  return {
    id,
    label,
    icon,
    press,
    opensDialog: !confirm,
    confirmation: confirm ? { title: `${label}？`, tone } : null,
    testID: TESTIDS.uiGalleryTarget(`room-menu-${id}`),
  };
}

function section(
  id: RoomMenuSection['id'],
  title: string | null,
  ...groups: readonly RoomMenuGroup[]
): RoomMenuSection {
  return { id, title, groups };
}

const own = (...rows: readonly RoomMenuRow[]): RoomMenuGroup => ({ title: null, rows });

const guide = row('guide', '玩法', 'book-outline');
const strategy = row('strategy', '攻略', 'bulb-outline');
const notes = row('notes', '笔记', 'document-text-outline');

/** A submit row whose command never answers: pressed once, it stays busy for the shot. */
const neverAnswered: RoomKeyPress = {
  kind: 'submit',
  submit: {
    key: 'gallery-room-menu-busy',
    label: '标记机器人已查看',
    action: () => new Promise<never>(() => undefined),
  },
};

export const GALLERY_ROOM_MENUS: readonly {
  readonly id: string;
  readonly menu: RoomMenuModel;
}[] = [
  {
    // The host before the round: every safe section of one tile or two, then the danger key.
    id: 'host-lobby',
    menu: {
      sections: [
        section('round', '本局', own(row('suggest', '我来建议', 'create-outline'))),
        section('room', '房间', own(row('share', '分享房间', 'share-outline'))),
        section(
          'host',
          '主持',
          own(
            row('settings', '房间设置', 'options-outline'),
            row('music', '音乐设置', 'musical-notes-outline'),
          ),
        ),
        section(
          'danger',
          null,
          own(row('clear-seats', '清空座位', 'trash-outline', { tone: 'danger', confirm: true })),
        ),
      ],
    },
  },
  {
    // The host at the end: a titled host sub-group, and no danger section (no danger rule).
    id: 'host-ended',
    menu: {
      sections: [
        section('manual', '手册', own(guide, strategy, notes)),
        section('host', '主持', own(row('mvp', '评选 MVP', 'trophy-outline')), {
          title: '昨夜信息',
          rows: [
            row('deaths', '查看昨夜死讯', 'moon-outline'),
            row('announcement', '查看警长竞选（白天）', 'information-circle-outline'),
          ],
        }),
      ],
    },
  },
  {
    // The host in the sheriff election: a locked row with its reason, two danger keys.
    id: 'host-locked',
    menu: {
      sections: [
        section('manual', '手册', own(guide, strategy)),
        section(
          'host',
          '主持',
          own(
            row('bots-viewed', '标记机器人已查看', 'eye-outline', { press: neverAnswered }),
            row('music-locked', '音乐设置', 'musical-notes-outline', {
              press: { kind: 'blocked', reason: AUDIO_PLAYBACK_LOCK_REASON },
            }),
          ),
        ),
        section(
          'danger',
          null,
          own(
            row('self-destruct', '自爆结束竞选', 'warning-outline', {
              tone: 'danger',
              confirm: true,
            }),
            row('restart', '重新开始', 'refresh-outline', {
              tone: 'danger',
              confirm: true,
              press: { kind: 'blocked', reason: AUDIO_PLAYBACK_LOCK_REASON },
            }),
          ),
        ),
      ],
    },
  },
  {
    // The party tool after dealing: the host's 结束身份.
    id: 'host-toolbox',
    menu: {
      sections: [
        section('manual', '手册', own(guide)),
        section(
          'danger',
          null,
          own(
            row('end-session', '结束身份', 'stop-circle-outline', {
              tone: 'danger',
              confirm: true,
            }),
          ),
        ),
      ],
    },
  },
  {
    // A seated player before the round: the board suggestions, the guide, sharing the room.
    id: 'player',
    menu: {
      sections: [
        section(
          'round',
          '本局',
          own(
            row('suggest', '我来建议', 'create-outline'),
            row('suggestions', '查看建议 (2)', 'eye-outline'),
          ),
        ),
        section('manual', '手册', own(guide)),
        section('room', '房间', own(row('share', '分享房间', 'share-outline'))),
      ],
    },
  },
  {
    // A spectator in a full-screen game: the round's configuration and the guide.
    id: 'spectator',
    menu: {
      sections: [
        section('round', '本局', own(row('configuration', '本局配置', 'options-outline'))),
        section('manual', '手册', own(guide)),
      ],
    },
  },
];
