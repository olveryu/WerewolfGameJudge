import { GAME_TYPES } from '@game-judge/game-engine/platform/protocol/gameTypes';

import { gameGuideCover } from '@/features/navigation/model/gameBoxArt';
import { GAME_ACCOUNT_STATS_SECTIONS, gameModePresentation } from '@/games/catalog';

describe('GAME_ACCOUNT_STATS_SECTIONS media', () => {
  it.each(GAME_TYPES)('uses the matching box, square and guide art for %s', (gameType) => {
    const mode = gameModePresentation(gameType);
    expect(mode.boxArt.id).toBe(gameType);
    expect(mode.artUrl).toContain(`/game-art/${gameType}-square.webp`);
    expect(gameGuideCover(gameType)).toContain(`/game-art/${gameType}.webp`);
  });

  it('uses the same square in stats and recent rooms', () => {
    for (const section of GAME_ACCOUNT_STATS_SECTIONS) {
      expect(section.media.src, section.gameType).toBe(
        gameModePresentation(section.gameType).artUrl,
      );
    }
  });
});
