/** 身份轮次：开始时按剩余数量加权分配，不放回。 */

import { createSeededRng, randomIntInclusive } from '../../../platform/random/random';
import type { ToolboxIdentityConfig, ToolboxIdentityRound } from '../state/types';

export function createToolboxIdentityRound(
  config: ToolboxIdentityConfig,
  participantUserIds: readonly string[],
  randomSeed: string,
): ToolboxIdentityRound {
  const remaining = config.identities.map((identity) => identity.count);
  const rng = createSeededRng(`${randomSeed}:toolbox:identity`);
  const hands = participantUserIds.map((userId) => {
    const identityIndexes: number[] = [];
    for (let card = 0; card < config.cardsPerPlayer; card++) {
      const total = remaining.reduce((sum, count) => sum + count, 0);
      if (total <= 0) throw new Error('[FAIL-FAST] toolbox identity round has an empty deck');
      let position = randomIntInclusive(0, total - 1, rng);
      const index = remaining.findIndex((count) => {
        if (position < count) return true;
        position -= count;
        return false;
      });
      if (index < 0) throw new Error('[FAIL-FAST] toolbox identity draw exceeded the deck');
      const count = remaining[index];
      if (count === undefined) throw new Error('[FAIL-FAST] toolbox identity index is invalid');
      remaining[index] = count - 1;
      identityIndexes.push(index);
    }
    return { userId, identityIndexes };
  });
  return {
    config,
    remaining,
    hands,
  };
}
