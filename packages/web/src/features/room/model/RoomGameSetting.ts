/**
 * Public room settings rows: the lobby summary, the in-game configuration and the review
 * read the same rows, and settings shared across games are formatted here once.
 */
import { ADULT_WORDS_FIELD } from '@game-judge/game-engine/platform/config/configSchema';

/** One public setting as shown in the room summary and the in-game configuration. */
export interface RoomGameSetting {
  readonly icon:
    | 'star'
    | 'potion'
    | 'cards'
    | 'sand'
    | 'brush'
    | 'lamp'
    | 'scroll'
    | 'moon'
    | 'book'
    | 'ballot'
    | 'flag'
    | 'dice'
    | 'quill';
  readonly label: string;
  /** Complete text for the guide and other non-visual consumers. */
  readonly value: string;
  readonly enabled?: boolean;
  readonly quantity?: { readonly amount: number; readonly unit: string; readonly prefix: string };
}

/** Keep a readable value alongside its typographic parts. */
export function countSetting(
  icon: RoomGameSetting['icon'],
  label: string,
  amount: number,
  unit: string,
  prefix = '',
): RoomGameSetting {
  return { icon, label, value: `${prefix}${amount} ${unit}`, quantity: { amount, unit, prefix } };
}

/** Show the actual stage limit rather than only the switch state. */
export function stageLimitSetting(label: string, seconds: number | null): RoomGameSetting {
  return seconds === null
    ? { icon: 'sand', label, value: '不限时' }
    : countSetting('sand', label, seconds, '秒');
}

/** A read-only switch, not a configuration control. */
export function toggleSetting(
  icon: RoomGameSetting['icon'],
  label: string,
  enabled: boolean,
): RoomGameSetting {
  return { icon, label, value: enabled ? '开' : '关', enabled };
}

/** The same public title in the lobby and the configuration panel. */
export function formatRoomGameTitle(title: string, playerCount: number): string {
  return `${title}（${playerCount}人）`;
}

/** The 「成人内容」 row every word-library game shows, on or off. */
export function createAdultWordsSettingRow(config: {
  readonly includesAdultWords: boolean;
}): RoomGameSetting {
  return toggleSetting('moon', ADULT_WORDS_FIELD.label, config.includesAdultWords);
}

interface RelayWordSettings {
  readonly wordSource: 'normal' | 'absurd' | 'free';
  readonly includesAdultWords: boolean;
}

export function isRelayFieldVisible(key: string, config: RelayWordSettings): boolean {
  return key !== 'includesAdultWords' || config.wordSource !== 'free';
}

/** The two relays share public counts, word source and nullable timing rules. */
export function createRelaySettings(
  config: RelayWordSettings & {
    readonly numberOfPlayers: number;
    readonly stageLimitSeconds: number | null;
    readonly transitionDurationSeconds: number | null;
    readonly galleryItemDurationSeconds: number | null;
  },
  labels: { readonly free: string; readonly transition: string; readonly gallery: string },
): readonly RoomGameSetting[] {
  return [
    countSetting('flag', '总棒数', config.numberOfPlayers, '棒'),
    ...createRelayWordSettings(config, labels.free),
    stageLimitSetting('每棒限时', config.stageLimitSeconds),
    stageLimitSetting(labels.transition, config.transitionDurationSeconds),
    config.galleryItemDurationSeconds === null
      ? { icon: 'scroll', label: labels.gallery, value: '手动翻页' }
      : countSetting('scroll', labels.gallery, config.galleryItemDurationSeconds, '秒'),
  ];
}

function createRelayWordSettings(
  config: RelayWordSettings,
  freeLabel: string,
): readonly RoomGameSetting[] {
  const label = '题目来源';
  if (config.wordSource === 'free') return [{ icon: 'quill', label, value: freeLabel }];
  return [
    { icon: 'book', label, value: config.wordSource === 'normal' ? '正常' : '离谱' },
    createAdultWordsSettingRow(config),
  ];
}
