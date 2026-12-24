import { LAST_HOME_HERO_KEY } from '@/config/storageKeys';
import { storage } from '@/platform/storage/localStorage';

vi.mock('@/games/catalog', () => ({
  GAME_ROLE_PORTRAITS: [
    { image: { gameType: 'werewolf', roleId: 'villager', url: '/villager.webp' } },
    { image: { gameType: 'avalon', roleId: 'merlin', url: '/merlin.webp' } },
  ],
}));

/** A fresh module per test: each one is a new page load. */
async function loadStore() {
  vi.resetModules();
  return import('@/features/home/services/homeHeroStore');
}

describe('homeHeroStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('only keeps a committed picture, not an abandoned render', async () => {
    const { homeHeroOfThisLoad, rememberHomeHero } = await loadStore();
    const abandoned = homeHeroOfThisLoad(() => 0.99);
    const random = vi.fn(() => 0);

    const shown = homeHeroOfThisLoad(random);
    expect(shown.id).not.toBe(abandoned.id);
    expect(storage.getString(LAST_HOME_HERO_KEY)).toBeUndefined();
    rememberHomeHero(shown);
    expect(homeHeroOfThisLoad(() => 0.99)).toBe(shown);
    expect(random).toHaveBeenCalledOnce();
  });

  it('skips the recorded picture on the next load', async () => {
    const first = await loadStore();
    const shown = first.homeHeroOfThisLoad(() => 0);
    first.rememberHomeHero(shown);
    expect(storage.getString(LAST_HOME_HERO_KEY)).toBe(shown.id);

    const next = await loadStore();
    expect(next.homeHeroOfThisLoad(() => 0).id).not.toBe(shown.id);
  });

  it('treats a retired picture as nothing shown yet', async () => {
    storage.set(LAST_HOME_HERO_KEY, 'r99');
    const { homeHeroOfThisLoad } = await loadStore();

    expect(homeHeroOfThisLoad(() => 0).id).toBe('werewolf:villager');
  });
});
