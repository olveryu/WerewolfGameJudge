import { GAME_TYPES } from '@game-judge/game-engine/platform/protocol/gameTypes';

import {
  gameConfigCreateParentPath,
  gamePickerPath,
  gamePickerTierPath,
} from '@/features/navigation/model/gamePaths';
import {
  gamePickerEntries,
  gamePickerOptions,
  gamePickerTargetPath,
  parseGamePickerPurpose,
  parseGamePickerTier,
} from '@/features/navigation/model/gamePicker';
import { GAME_MODE_OPTIONS } from '@/games/catalog';
import { toolboxHome } from '@/games/toolbox/home';
import { werewolfHome } from '@/games/werewolf/home';

describe('game picker', () => {
  it('parses the two purposes and fails fast on anything else, a missing one included', () => {
    expect(parseGamePickerPurpose('create')).toBe('create');
    expect(parseGamePickerPurpose('guide')).toBe('guide');
    expect(() => parseGamePickerPurpose(null)).toThrow('[FAIL-FAST]');
    expect(() => parseGamePickerPurpose('play')).toThrow('[FAIL-FAST]');
  });

  it('parses the two tiers and fails fast on anything else', () => {
    expect(parseGamePickerTier('main')).toBe('main');
    expect(parseGamePickerTier('mini')).toBe('mini');
    expect(() => parseGamePickerTier(undefined)).toThrow('[FAIL-FAST]');
    expect(() => parseGamePickerTier('party')).toThrow('[FAIL-FAST]');
  });

  it('builds the entry page and shelf paths with their purpose', () => {
    expect(gamePickerPath('guide')).toBe('/games?purpose=guide');
    expect(gamePickerTierPath('create', 'mini')).toBe('/games/mini?purpose=create');
  });

  it('lists every game once in the guide, in GAME_TYPES order within each tier', () => {
    const listed = [...gamePickerOptions('guide', 'main'), ...gamePickerOptions('guide', 'mini')];
    expect(listed.map((option) => option.gameType).sort()).toEqual(
      GAME_MODE_OPTIONS.map((option) => option.gameType).sort(),
    );
    for (const tier of ['main', 'mini'] as const) {
      const order = gamePickerOptions('guide', tier).map((option) =>
        GAME_TYPES.indexOf(option.gameType),
      );
      expect(order).toEqual([...order].sort((a, b) => a - b));
    }
  });

  it('leaves games created from Home off the create shelves', () => {
    const homeCreated = GAME_MODE_OPTIONS.filter((option) => option.createPlacement === 'home');
    const created = [
      ...gamePickerOptions('create', 'main'),
      ...gamePickerOptions('create', 'mini'),
    ];
    for (const option of homeCreated) expect(created).not.toContain(option);
  });

  it('counts each entry box from the shelf it opens', () => {
    for (const purpose of ['create', 'guide'] as const) {
      expect(gamePickerEntries(purpose).map(({ tier, count }) => [tier, count])).toEqual([
        ['main', gamePickerOptions(purpose, 'main').length],
        ['mini', gamePickerOptions(purpose, 'mini').length],
      ]);
    }
  });

  it('opens a game configuration to create, its guide to read', () => {
    expect(gamePickerTargetPath('create', 'avalon')).toBe('/game/avalon/config/create');
    expect(gamePickerTargetPath('guide', 'avalon')).toBe('/game/avalon/guide');
  });

  it('returns a configuration opened without history to where the game is created from', () => {
    expect(gameConfigCreateParentPath(werewolfHome.mode)).toBe('/games/main?purpose=create');
    expect(gameConfigCreateParentPath(toolboxHome.mode)).toBe('/');
  });
});
