/**
 * Public room settings rows: the lobby summary, the in-game configuration and the review
 * read the same rows, and settings shared across games are formatted here once.
 */
import { ADULT_WORDS_FIELD } from '@game-judge/game-engine/platform/config/configSchema';

/** One public setting as shown in the room summary and the in-game configuration. */
export interface RoomGameSetting {
  readonly label: string;
  readonly value: string;
}

/** The 「成人内容」 row every word-library game shows, on or off. */
export function createAdultWordsSettingRow(config: {
  readonly includesAdultWords: boolean;
}): RoomGameSetting {
  return { label: ADULT_WORDS_FIELD.label, value: config.includesAdultWords ? '开' : '关' };
}

/** The same row as one phrase for the configuration page's summary line. */
export function describeAdultWordsSetting(config: {
  readonly includesAdultWords: boolean;
}): string {
  const { label, value } = createAdultWordsSettingRow(config);
  return `${label}：${value}`;
}
