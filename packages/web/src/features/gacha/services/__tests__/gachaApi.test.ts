import { REWARD_POOL } from '@game-judge/game-engine/product/rewards';
import { QueryClient } from '@tanstack/react-query';

import { respondWithJson, spyOnApiJson } from '@/test-utils/apiClient';

import { gachaStatusOptions } from '../../queries/gachaQueryOptions';
import { claimDailyReward, exchangeShard, fetchGachaStatus, openPack } from '../gachaApi';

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

  it('keeps the same preflight URL across balance and cooldown changes', async () => {
    const client = new QueryClient();
    const options = gachaStatusOptions('owner');
    for (const normalPacks of [0, 1, 2, 3]) {
      const status = { normalPacks, goldenPacks: 1, shards: 5, unlockedCount: 1 };
      const waitMs = normalPacks === 0 ? 0 : 100;
      respondToGet({ status, waitMs });
      await client.invalidateQueries({ queryKey: options.queryKey });
      await expect(client.fetchQuery(options)).resolves.toEqual({ ...status, waitMs });
      expect(jsonSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({ method: 'GET', path: '/api/gacha/status?sync=1' }),
      );
    }
    client.clear();
  });

  it('strictly decodes both status protocols', async () => {
    const status = { normalPacks: 3, goldenPacks: 1, shards: 5, unlockedCount: 1 };
    respondToGet({ unchanged: true, waitMs: 1 });
    await expect(fetchGachaStatus()).rejects.toThrow();
    respondToGet({ ...status, waitMs: 0 });
    await expect(fetchGachaStatus()).rejects.toThrow();
    respondToGet({ status, waitMs: 0, extra: true });
    await expect(fetchGachaStatus()).rejects.toThrow();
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
