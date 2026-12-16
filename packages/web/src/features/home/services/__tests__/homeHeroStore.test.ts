import { LAST_HOME_HERO_KEY } from '@/config/storageKeys';
import { storage } from '@/platform/storage/localStorage';

/** A fresh module per test: each one is a new page load. */
async function loadStore() {
  vi.resetModules();
  return import('@/features/home/services/homeHeroStore');
}

describe('homeHeroStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('keeps one picture for the whole page load and writes nothing until it is recorded', async () => {
    const { homeHeroOfThisLoad } = await loadStore();
    const random = vi.fn(() => 0);

    expect(homeHeroOfThisLoad(random)).toBe('r01');
    expect(homeHeroOfThisLoad(() => 0.99)).toBe('r01');
    expect(random).toHaveBeenCalledOnce();
    expect(storage.getString(LAST_HOME_HERO_KEY)).toBeUndefined();
  });

  it('skips the recorded picture on the next load', async () => {
    const first = await loadStore();
    first.rememberHomeHero(first.homeHeroOfThisLoad(() => 0));
    expect(storage.getString(LAST_HOME_HERO_KEY)).toBe('r01');

    const next = await loadStore();
    expect(next.homeHeroOfThisLoad(() => 0)).toBe('r02');
  });

  it('treats a retired picture as nothing shown yet', async () => {
    storage.set(LAST_HOME_HERO_KEY, 'r99');
    const { homeHeroOfThisLoad } = await loadStore();

    expect(homeHeroOfThisLoad(() => 0)).toBe('r01');
  });
});
