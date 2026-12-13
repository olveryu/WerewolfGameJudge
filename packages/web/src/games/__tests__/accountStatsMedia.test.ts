/**
 * The statistics game sheet draws each game's cover (GAME_ACCOUNT_STATS_SECTIONS `media`). Art is
 * optional on a game's home mode — the new-game generator writes none — so a game with statistics
 * and no art gets its icon on its cover fill, never an error.
 */
import { avalonHome } from '@/games/avalon/home';
import { GAME_ACCOUNT_STATS_SECTIONS } from '@/games/catalog';
import { colors } from '@/theme/colors';

vi.mock('@/games/avalon/home', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/games/avalon/home')>();
  const mode = Object.fromEntries(
    Object.entries(actual.avalonHome.mode).filter(([key]) => key !== 'artUrl'),
  );
  return { avalonHome: { ...actual.avalonHome, mode } };
});

describe('GAME_ACCOUNT_STATS_SECTIONS media', () => {
  it('gives a game without art its icon on its cover fill', () => {
    const avalon = GAME_ACCOUNT_STATS_SECTIONS.find((section) => section.gameType === 'avalon');
    if (avalon === undefined) throw new Error('Expected Avalon to declare account statistics');
    expect(avalon.media.src).toBeUndefined();
    expect(avalon.media.fill).toBe(colors.info);
    expect(avalon.media.Icon).toBe(avalonHome.mode.Icon);
  });

  it('gives every other game its cover art', () => {
    for (const section of GAME_ACCOUNT_STATS_SECTIONS) {
      if (section.gameType === 'avalon') continue;
      expect(section.media.src, section.gameType).toEqual(expect.any(String));
    }
  });
});
