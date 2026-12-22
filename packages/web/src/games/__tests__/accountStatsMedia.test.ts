/**
 * The statistics game sheet draws each game's cover (GAME_ACCOUNT_STATS_SECTIONS `media`). Art is
 * optional on a game's home mode — the new-game generator writes none — so a game with statistics
 * and no art gets its icon on its cover fill, never an error.
 */
import { GAME_ACCOUNT_STATS_SECTIONS } from '@/games/catalog';
import { foreheadHome } from '@/games/forehead/home';

describe('GAME_ACCOUNT_STATS_SECTIONS media', () => {
  it('gives a game without art its icon on its cover fill', () => {
    const forehead = GAME_ACCOUNT_STATS_SECTIONS.find((section) => section.gameType === 'forehead');
    if (forehead === undefined) throw new Error('Expected Forehead to declare account statistics');
    expect(forehead.media.src).toBeUndefined();
    expect(forehead.media.fill).toBe(foreheadHome.mode.coverFill);
    expect(forehead.media.Icon).toBe(foreheadHome.mode.Icon);
  });

  it('gives every other game its cover art', () => {
    for (const section of GAME_ACCOUNT_STATS_SECTIONS) {
      if (section.gameType === 'forehead') continue;
      expect(section.media.src, section.gameType).toEqual(expect.any(String));
    }
  });
});
