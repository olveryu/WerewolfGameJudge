/**
 * Secret Hitler's BGM lifecycle mapping: every engine phase has an explicit lifecycle, and
 * pending narration is always automatic. Shared semantics are pinned in the shared hook's test.
 */
import {
  projectSecrethitlerStateForUser,
  SECRETHITLER_PHASES,
} from '@game-judge/game-engine/games/secrethitler/public';
import { expect, it } from 'vitest';

import { buildSecrethitlerPhaseStates } from '@/test-utils/secrethitlerState';

import { resolveSecrethitlerBgmLifecycle } from '../useSecrethitlerAudioOrchestration';

const EXPECTED = {
  lobby: 'off',
  viewing: 'off',
  night: 'auto',
  election: 'manual',
  voting: 'manual',
  legislativePresident: 'manual',
  legislativeChancellor: 'manual',
  vetoResponse: 'manual',
  publicResult: 'manual',
  executive: 'manual',
  investigationResult: 'manual',
  ended: 'off',
} as const;

it('maps every engine phase to its lifecycle, and pending narration to auto', () => {
  const states = buildSecrethitlerPhaseStates();
  expect([...states.keys()].sort()).toEqual([...SECRETHITLER_PHASES].sort());
  for (const kind of SECRETHITLER_PHASES) {
    const state = states.get(kind);
    if (state === undefined) throw new Error(`Missing fixture for phase ${kind}`);
    const view = projectSecrethitlerStateForUser(state, 'host');
    expect(resolveSecrethitlerBgmLifecycle({ ...view, isAudioPlaying: false })).toBe(
      EXPECTED[kind],
    );
    expect(resolveSecrethitlerBgmLifecycle({ ...view, isAudioPlaying: true })).toBe('auto');
  }
});
