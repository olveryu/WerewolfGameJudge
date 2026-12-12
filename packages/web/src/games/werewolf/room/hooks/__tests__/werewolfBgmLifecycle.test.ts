/**
 * Werewolf's BGM lifecycle mapping: every game status has an explicit lifecycle, and pending
 * narration is always automatic. Shared semantics are pinned in the shared hook's test.
 */
import { GameStatus } from '@game-judge/game-engine/games/werewolf/public';
import { expect, it } from 'vitest';

import { buildWerewolfTestState } from '@/test-utils/werewolfState';

import { resolveWerewolfBgmLifecycle } from '../useWerewolfAudioOrchestration';

const EXPECTED = {
  [GameStatus.Unseated]: 'off',
  [GameStatus.Seated]: 'off',
  [GameStatus.Assigned]: 'off',
  [GameStatus.Ready]: 'off',
  [GameStatus.Ongoing]: 'auto',
  [GameStatus.Day]: 'off',
  [GameStatus.Ended]: 'off',
} as const;

it('maps every game status to its lifecycle, and pending narration to auto', () => {
  const statuses = Object.values(GameStatus);
  expect(Object.keys(EXPECTED).sort()).toEqual([...statuses].sort());
  for (const status of statuses) {
    expect(
      resolveWerewolfBgmLifecycle(buildWerewolfTestState({ status, isAudioPlaying: false })),
    ).toBe(EXPECTED[status]);
    expect(
      resolveWerewolfBgmLifecycle(buildWerewolfTestState({ status, isAudioPlaying: true })),
    ).toBe('auto');
  }
});
