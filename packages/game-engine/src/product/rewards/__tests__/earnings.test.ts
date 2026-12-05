import {
  DAILY_COMPLETION_GOLDEN_PACKS,
  DAILY_LOGIN_NORMAL_PACKS,
  GAME_COMPLETION_REWARDS,
  getMvpGoldenPacks,
  LEVEL_UP_GOLDEN_PACKS,
  WELCOME_PACKS,
  WEREWOLF_GAME_NORMAL_PACKS,
} from '../earnings';

describe('card pack earnings', () => {
  it('every finished game gives one normal pack', () => {
    for (const rewards of Object.values(GAME_COMPLETION_REWARDS)) {
      expect(rewards.packsEarned).toBe(1);
    }
    expect(WEREWOLF_GAME_NORMAL_PACKS).toBe(1);
  });

  it('gives the approved per-source pack counts', () => {
    expect(LEVEL_UP_GOLDEN_PACKS).toBe(1);
    expect(DAILY_COMPLETION_GOLDEN_PACKS).toBe(1);
    expect(DAILY_LOGIN_NORMAL_PACKS).toBe(1);
    expect(WELCOME_PACKS).toEqual({ normalPacks: 1, goldenPacks: 1 });
  });

  it.each([
    [0, 0],
    [5, 0],
    [6, 1],
    [9, 1],
    [10, 2],
    [12, 2],
    [20, 2],
  ])('awards %s starting humans %s MVP golden packs', (humanPlayerCount, expected) => {
    expect(getMvpGoldenPacks(humanPlayerCount)).toBe(expected);
  });

  it('fails fast on an invalid roster size', () => {
    expect(() => getMvpGoldenPacks(-1)).toThrow('[FAIL-FAST]');
    expect(() => getMvpGoldenPacks(6.5)).toThrow('[FAIL-FAST]');
  });
});
