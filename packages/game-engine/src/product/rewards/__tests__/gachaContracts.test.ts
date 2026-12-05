import {
  parseGachaDailyRewardResponse,
  parseGachaExchangeResponse,
  parseGachaLegacyDrawResponse,
  parseGachaOpenResponse,
  parseGachaStatus,
  REWARD_POOL,
} from '../index';

const reward = REWARD_POOL[0];
if (reward === undefined) throw new Error('Reward catalog must not be empty');

const card = {
  rarity: reward.rarity,
  rewardType: reward.type,
  rewardId: reward.id,
  isNew: true,
  isPityTriggered: false,
  isDuplicate: false,
  shardsAwarded: 0,
};

const openResponse = {
  packId: '7b1f0e4a-5d1c-4b8e-9a1f-1c2d3e4f5a6b',
  packType: 'normal',
  cards: [card, card, card, card, card],
  totalShardsAwarded: 0,
  remaining: { normalPacks: 2, goldenPacks: 1 },
};

const legacyDrawResponse = {
  results: [card],
  totalShardsAwarded: 0,
  remaining: { normalDraws: 2, goldenDraws: 1 },
};

describe('gacha runtime contracts', () => {
  it('decodes every canonical response shape', () => {
    expect(
      parseGachaStatus({ normalPacks: 2, goldenPacks: 1, shards: 5, unlockedCount: 1 }),
    ).toEqual({ normalPacks: 2, goldenPacks: 1, shards: 5, unlockedCount: 1 });
    expect(parseGachaOpenResponse(openResponse)).toEqual(openResponse);
    expect(parseGachaLegacyDrawResponse(legacyDrawResponse)).toEqual(legacyDrawResponse);
    expect(parseGachaDailyRewardResponse({ claimed: true, normalPacksAdded: 1 })).toEqual({
      claimed: true,
      normalPacksAdded: 1,
    });
    expect(parseGachaDailyRewardResponse({ claimed: false, reason: 'cooldown' })).toEqual({
      claimed: false,
      reason: 'cooldown',
    });
    expect(
      parseGachaExchangeResponse({
        rewardId: reward.id,
        rewardType: reward.type,
        rarity: reward.rarity,
        cost: 10,
        remainingShards: 5,
      }),
    ).toMatchObject({ rewardId: reward.id });
  });

  it('rejects the ticket-era status shape', () => {
    expect(() =>
      parseGachaStatus({
        normalDraws: 2,
        goldenDraws: 1,
        normalPity: 0,
        goldenPity: 0,
        shards: 5,
        unlockedCount: 1,
      }),
    ).toThrow();
  });

  it.each([
    { ...openResponse, compatibility: true },
    { ...openResponse, totalShardsAwarded: 1 },
    { ...openResponse, cards: [card, card, card, card] },
    { ...openResponse, packType: 'silver' },
    { ...openResponse, packId: '' },
    {
      ...openResponse,
      cards: [card, card, card, card, { ...card, isNew: true, isDuplicate: true }],
    },
    { ...openResponse, cards: [{ ...card, isPityTriggered: true }, card, card, card, card] },
    {
      ...openResponse,
      cards: [card, card, card, card, { ...card, rewardType: 'not-a-reward-type' }],
    },
    { ...openResponse, remaining: { normalDraws: 2, goldenDraws: 1 } },
  ])('rejects an open response that violates the shared contract', (value) => {
    expect(() => parseGachaOpenResponse(value)).toThrow();
  });

  it.each([
    { ...legacyDrawResponse, totalShardsAwarded: 1 },
    { ...legacyDrawResponse, results: [] },
  ])('rejects a legacy draw response that violates the shared contract', (value) => {
    expect(() => parseGachaLegacyDrawResponse(value)).toThrow();
  });

  it('rejects undeclared daily-reward variants', () => {
    expect(() =>
      parseGachaDailyRewardResponse({ claimed: false, reason: 'legacy-cooldown' }),
    ).toThrow();
    expect(() =>
      parseGachaDailyRewardResponse({ claimed: true, normalDrawsAdded: 3, goldenDrawsAdded: 1 }),
    ).toThrow();
  });
});
