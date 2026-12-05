/**
 * Rate disclosure: the daily-target source tells each game's count, as the registry declares it.
 */
import { GAME_REGISTRY } from '@game-judge/game-engine/games/registry';
import { GAME_TYPES } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { render, screen, within } from '@testing-library/react';

import { DAILY_TARGET_SOURCE_TEXT } from '@/features/gacha/packRewardCopy';
import { gameDisplayName } from '@/games/catalog';
import { RateDisclosureModal } from '@/routes/gacha/components/RateDisclosureModal';

describe('RateDisclosureModal pack sources', () => {
  it('names every production game under its daily target, and the games without one', () => {
    render(<RateDisclosureModal open onClose={() => {}} />);
    const sources = screen.getByRole('table', { name: '卡包获取' });
    const row = within(sources).getByRole('rowheader', {
      name: new RegExp(`^${DAILY_TARGET_SOURCE_TEXT}`),
    });
    const lines = [...row.querySelectorAll('.rate-source-detail')].map((line) => line.textContent);

    for (const gameType of GAME_TYPES) {
      const { isProduction, rewards } = GAME_REGISTRY[gameType];
      if (!isProduction || rewards.policy === 'none') continue;
      const name = gameDisplayName(gameType);
      const line = lines.find((text) => text?.split(/[：、]|不计$/).includes(name));
      if (rewards.policy === 'flat') {
        expect(line).toMatch(new RegExp(`^${rewards.dailyCompletionTarget} 局：`));
      } else {
        expect(line).toMatch(/不计$/);
      }
    }
  });
});
