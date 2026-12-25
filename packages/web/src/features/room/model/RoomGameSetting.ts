/**
 * Public room settings rows: the lobby summary, the in-game configuration and the review
 * read the same rows, and settings shared across games are formatted here once.
 */
import { ADULT_WORDS_FIELD } from '@game-judge/game-engine/platform/config/configSchema';

/** One public setting as shown in the room summary and the in-game configuration. */
export interface RoomGameSetting {
  readonly illustration?: string;
  readonly label: string;
  readonly value: string;
}

/** The same public title in the lobby and the configuration panel. */
export function formatRoomGameTitle(title: string, playerCount: number): string {
  return `${title}（${playerCount}人）`;
}

/** The 「成人内容」 row every word-library game shows, on or off. */
export function createAdultWordsSettingRow(config: {
  readonly includesAdultWords: boolean;
}): RoomGameSetting {
  return { label: ADULT_WORDS_FIELD.label, value: config.includesAdultWords ? '开' : '关' };
}

interface RelayWordSettings {
  readonly wordSource: 'normal' | 'absurd' | 'free';
  readonly includesAdultWords: boolean;
}

export function isRelayFieldVisible(key: string, config: RelayWordSettings): boolean {
  return key !== 'includesAdultWords' || config.wordSource !== 'free';
}

export function createRelayWordSettings(
  config: RelayWordSettings,
  freeLabel: string,
): readonly RoomGameSetting[] {
  const label = '题目来源';
  if (config.wordSource === 'free') return [{ label, value: freeLabel }];
  return [
    { label, value: config.wordSource === 'normal' ? '正常' : '离谱' },
    createAdultWordsSettingRow(config),
  ];
}
