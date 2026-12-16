import { AudioService } from '@/services/infra/AudioService';

import {
  GAME_ACCOUNT_STATS_SECTIONS,
  GAME_MODE_OPTIONS,
  GAME_ROLE_PORTRAITS,
  gameDisplayName,
  loadClientGameAudioPreviews,
} from '../catalog';

vi.mock('@game-judge/game-engine/games/registry', async (importOriginal) => {
  const { GAME_REGISTRY } =
    await importOriginal<typeof import('@game-judge/game-engine/games/registry')>();
  return {
    GAME_REGISTRY: {
      ...GAME_REGISTRY,
      avalon: { ...GAME_REGISTRY.avalon, isProduction: false },
    },
  };
});

it('keeps a hidden game addressable without advertising it on player surfaces', async () => {
  expect(gameDisplayName('avalon')).toBe('阿瓦隆');
  expect(GAME_MODE_OPTIONS.some((option) => option.gameType === 'avalon')).toBe(false);
  expect(GAME_ACCOUNT_STATS_SECTIONS.some((section) => section.gameType === 'avalon')).toBe(false);
  expect(
    GAME_ROLE_PORTRAITS.some((portrait) => portrait.displayName === gameDisplayName('avalon')),
  ).toBe(false);
  const previews = await loadClientGameAudioPreviews(new AudioService());
  expect(previews.map((preview) => preview.gameType)).toEqual(['werewolf']);
});
