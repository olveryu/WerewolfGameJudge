import { ADULT_WORDS_FIELD } from '@game-judge/game-engine/platform/config/configSchema';

import { createAdultWordsSettingRow } from '../RoomGameSetting';

it.each([
  [false, '关'],
  [true, '开'],
] as const)(
  'shows the adult-words setting whether it is on or off (%s)',
  (includesAdultWords, value) => {
    expect(createAdultWordsSettingRow({ includesAdultWords })).toEqual({
      icon: 'moon',
      enabled: includesAdultWords,
      label: ADULT_WORDS_FIELD.label,
      value,
    });
  },
);
