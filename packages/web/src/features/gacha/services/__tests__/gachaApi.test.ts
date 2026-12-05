import { REWARD_POOL } from '@game-judge/game-engine/product/rewards';

import { respondWithJson, spyOnApiJson } from '@/test-utils/apiClient';

import {
  claimDailyReward,
  exchangeShard,
  fetchGachaStatus,
  openPack,
  replayLegacyDraw,
} from '../gachaApi';

const jsonSpy = spyOnApiJson();

function respondToGet(value: unknown): void {
  respondWithJson(jsonSpy, value);
}

function respondToPost(value: unknown): void {
  respondWithJson(jsonSpy, value);
}

describe('gachaApi response contracts', () => {
  beforeEach(() => {
    jsonSpy.mockReset();
  });

  it('decodes every gacha response variant', async () => {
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
    respondToGet({ normalPacks: 3, goldenPacks: 1, shards: 5, unlockedCount: 1 });
    respondToPost({
      packId: 'pack-key',
      packType: 'normal',
      cards: [card, card, card, card, card],
      totalShardsAwarded: 0,
      remaining: { normalPacks: 2, goldenPacks: 1 },
    });
    respondToPost({
      results: [card],
      totalShardsAwarded: 0,
      remaining: { normalDraws: 2, goldenDraws: 1 },
    });
    respondToPost({ claimed: false, reason: 'cooldown' });
    respondToPost({
      rewardId: reward.id,
      rewardType: reward.type,
      rarity: reward.rarity,
      cost: 10,
      remainingShards: 5,
    });

    await expect(fetchGachaStatus()).resolves.toEqual({
      normalPacks: 3,
      goldenPacks: 1,
      shards: 5,
      unlockedCount: 1,
    });
    await expect(openPack('normal', 'pack-key')).resolves.toMatchObject({
      packId: 'pack-key',
      cards: [{ rewardId: reward.id }, {}, {}, {}, {}],
    });
    await expect(replayLegacyDraw('normal', 1, 'draw-key')).resolves.toMatchObject({
      results: [{ rewardId: reward.id }],
    });
    await expect(claimDailyReward()).resolves.toEqual({ claimed: false, reason: 'cooldown' });
    await expect(exchangeShard(reward.id, 'exchange-key')).resolves.toMatchObject({
      rewardId: reward.id,
    });
  });

  it('rejects a reward unknown to the active product catalog', async () => {
    const unknown = {
      rarity: 'common',
      rewardType: 'avatar',
      rewardId: 'future-reward',
      isNew: true,
      isPityTriggered: false,
      isDuplicate: false,
      shardsAwarded: 0,
    };
    respondToPost({
      packId: 'pack-key',
      packType: 'normal',
      cards: [unknown, unknown, unknown, unknown, unknown],
      totalShardsAwarded: 0,
      remaining: { normalPacks: 0, goldenPacks: 0 },
    });

    await expect(openPack('normal', 'pack-key')).rejects.toThrow('registered reward ID');
  });
});
