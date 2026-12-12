import {
  ADULT_WORDS_FIELD,
  DEFAULT_INCLUDES_ADULT_WORDS,
  type GameConfigSchema,
} from '@game-judge/game-engine/platform/config/configSchema';

import { getRememberedGameConfig, setRememberedGameConfigField } from '../rememberedGameConfigs';

interface WordLibraryConfig {
  readonly includesAdultWords: boolean;
}

/** Every word-library game declares this exact field (engine capabilities contract). */
const SCHEMA: GameConfigSchema<WordLibraryConfig> = {
  fields: { includesAdultWords: ADULT_WORDS_FIELD },
  defaults: { includesAdultWords: DEFAULT_INCLUDES_ADULT_WORDS },
  validate: () => null,
};

beforeEach(() => {
  localStorage.clear();
});

it('creates a room with adult words off when the host never chose', () => {
  expect(getRememberedGameConfig('drawguess', SCHEMA)).toEqual({ includesAdultWords: false });
});

it('creates the next room with the adult-words choice the host last made, per game', () => {
  setRememberedGameConfigField('drawguess', 'includesAdultWords', true);
  expect(getRememberedGameConfig('drawguess', SCHEMA)).toEqual({ includesAdultWords: true });
  expect(getRememberedGameConfig('decrypto', SCHEMA)).toEqual({ includesAdultWords: false });
  setRememberedGameConfigField('drawguess', 'includesAdultWords', false);
  expect(getRememberedGameConfig('drawguess', SCHEMA)).toEqual({ includesAdultWords: false });
});
