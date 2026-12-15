import { LAST_HOME_HERO_KEY } from '@/config/storageKeys';
import { takeHomeHero } from '@/features/home/services/homeHeroStore';
import { storage } from '@/services/infra/localStorage';

describe('takeHomeHero', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('records the pick and skips it next time', () => {
    expect(takeHomeHero(() => 0)).toBe('r01');
    expect(storage.getString(LAST_HOME_HERO_KEY)).toBe('r01');
    expect(takeHomeHero(() => 0)).toBe('r02');
    expect(storage.getString(LAST_HOME_HERO_KEY)).toBe('r02');
  });

  it('treats a retired picture as nothing shown yet', () => {
    storage.set(LAST_HOME_HERO_KEY, 'r99');
    expect(takeHomeHero(() => 0)).toBe('r01');
  });
});
