/**
 * rememberConfigField: the one remembered-preference write. Only fields that opt in are stored;
 * a failed write is reported once and never thrown back into the edit.
 */
import {
  ADULT_WORDS_FIELD,
  DEFAULT_INCLUDES_ADULT_WORDS,
  type GameConfigSchema,
  type ToggleFieldSpec,
} from '@game-judge/game-engine/platform/config/configSchema';

import { getRememberedGameConfig } from '@/features/settings/rememberedGameConfigs';
import { storage } from '@/platform/storage/localStorage';
import { showErrorToast } from '@/utils/alertPresets';

import { rememberConfigField } from '../rememberConfigField';

vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showErrorToast: vi.fn(),
}));

interface WordLibraryConfig {
  readonly includesAdultWords: boolean;
}

const SCHEMA: GameConfigSchema<WordLibraryConfig> = {
  fields: { includesAdultWords: ADULT_WORDS_FIELD },
  defaults: { includesAdultWords: DEFAULT_INCLUDES_ADULT_WORDS },
  validate: () => null,
};

const NOT_REMEMBERED: ToggleFieldSpec = { kind: 'toggle', label: '本局开关' };

beforeEach(() => {
  localStorage.clear();
  vi.mocked(showErrorToast).mockClear();
});

it('stores the value of a field that opts in to being remembered', () => {
  rememberConfigField('drawguess', 'includesAdultWords', ADULT_WORDS_FIELD, true);
  expect(getRememberedGameConfig('drawguess', SCHEMA)).toEqual({ includesAdultWords: true });
});

it('writes nothing for a field that does not opt in, or a fixed field', () => {
  const set = vi.spyOn(storage, 'set');
  rememberConfigField('drawguess', 'includesAdultWords', NOT_REMEMBERED, true);
  rememberConfigField('drawguess', 'includesAdultWords', { kind: 'fixed', value: true }, true);
  expect(set).not.toHaveBeenCalled();
  expect(getRememberedGameConfig('drawguess', SCHEMA)).toEqual({ includesAdultWords: false });
});

it('reports a failed write under one label without throwing into the edit', () => {
  const error = new Error('Storage disabled');
  error.name = 'SecurityError';
  vi.spyOn(storage, 'set').mockImplementationOnce(() => {
    throw error;
  });
  expect(() =>
    rememberConfigField('drawguess', 'includesAdultWords', ADULT_WORDS_FIELD, true),
  ).not.toThrow();
  expect(showErrorToast).toHaveBeenCalledTimes(1);
  expect(showErrorToast).toHaveBeenCalledWith('保存设置偏好失败', expect.any(String));
  expect(getRememberedGameConfig('drawguess', SCHEMA)).toEqual({ includesAdultWords: false });
});
