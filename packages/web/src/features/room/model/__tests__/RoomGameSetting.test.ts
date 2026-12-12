import { ADULT_WORDS_FIELD } from '@game-judge/game-engine/platform/config/configSchema';

import { createAdultWordsSettingRow, describeAdultWordsSetting } from '../RoomGameSetting';

it.each([
  [false, '关'],
  [true, '开'],
] as const)(
  'shows the adult-words setting whether it is on or off (%s)',
  (includesAdultWords, value) => {
    expect(createAdultWordsSettingRow({ includesAdultWords })).toEqual({
      label: ADULT_WORDS_FIELD.label,
      value,
    });
    expect(describeAdultWordsSetting({ includesAdultWords })).toBe(`成人内容：${value}`);
  },
);
