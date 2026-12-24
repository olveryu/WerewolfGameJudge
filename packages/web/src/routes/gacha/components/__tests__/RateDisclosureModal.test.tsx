/**
 * Rate disclosure: the daily-target source tells each game's count, as the registry declares it.
 */
import { GAME_REGISTRY } from '@game-judge/game-engine/games/registry';
import { GAME_TYPES } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { GOLDEN_RATES, NORMAL_RATES, SHARD_VALUES } from '@game-judge/game-engine/product/rewards';
import { render, screen, within } from '@testing-library/react';

import { RARITY_ORDER, RARITY_VISUAL } from '@/config/rarityVisual';
import { DAILY_TARGET_SOURCE_TEXT } from '@/features/gacha/packRewardCopy';
import { gameDisplayName } from '@/games/catalog';
import { RateDisclosureModal } from '@/routes/gacha/components/RateDisclosureModal';

describe('RateDisclosureModal pack sources', () => {
  it('keeps each guaranteed rarity with its own pack in the note', () => {
    render(<RateDisclosureModal open onClose={() => {}} />);
    const [normal, golden] = within(screen.getByRole('list', { name: '包内保底' })).getAllByRole(
      'listitem',
    );
    expect(normal).toHaveTextContent('普通卡包至少 1 张稀有以上');
    expect(golden).toHaveTextContent('黄金卡包至少 1 张史诗以上');
  });

  it('pairs each tier with both pool rates and the duplicate payout in header order', () => {
    render(<RateDisclosureModal open onClose={() => {}} />);
    const table = within(screen.getByRole('table', { name: '每张卡的概率与重复碎片转化' }));
    expect(table.getAllByRole('columnheader').map((cell) => cell.textContent?.trim())).toEqual([
      '稀有度',
      '普通卡包',
      '黄金卡包',
      '重复碎片',
    ]);
    for (const rarity of RARITY_ORDER) {
      const row = table.getByRole('rowheader', { name: RARITY_VISUAL[rarity].label }).closest('tr');
      if (!row) throw new Error('Missing rarity row');
      expect(
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      ).toEqual([
        `${NORMAL_RATES[rarity]}%`,
        `${GOLDEN_RATES[rarity]}%`,
        String(SHARD_VALUES[rarity]),
      ]);
    }
  });

  it('names every production game under its daily target, and the games without one', () => {
    render(<RateDisclosureModal open onClose={() => {}} />);
    const group = screen.getByRole('heading', { name: '每日挑战' }).closest('section');
    if (!group) throw new Error('Missing daily challenge section');
    expect(group).toHaveTextContent(DAILY_TARGET_SOURCE_TEXT);
    expect(group).toHaveTextContent('黄金卡包 ×1');

    for (const gameType of GAME_TYPES) {
      const { isProduction, rewards } = GAME_REGISTRY[gameType];
      if (!isProduction || rewards.policy === 'none') continue;
      const name = gameDisplayName(gameType);
      if (rewards.policy === 'flat') {
        const list = within(group).getByRole('list', {
          name: `${rewards.dailyCompletionTarget} 局`,
        });
        expect(within(list).getByText(name)).toBeInTheDocument();
      } else {
        expect(within(group).getByText(/不计入每日局数/)).toHaveTextContent(name);
      }
    }
  });

  it('distinguishes alternative MVP totals from the two simultaneous welcome packs', () => {
    render(<RateDisclosureModal open onClose={() => {}} />);
    const tiers = within(screen.getByRole('list', { name: '狼人杀 MVP' })).getAllByRole('listitem');
    expect(tiers).toHaveLength(2);
    expect(tiers[0]).toHaveTextContent(/6–9 名真人\s*黄金卡包 ×1/);
    expect(tiers[1]).toHaveTextContent(/10 名真人及以上\s*黄金卡包 ×2/);
    expect(screen.getByRole('group', { name: '新账号' })).toHaveTextContent(
      /普通卡包 ×1\s*黄金卡包 ×1/,
    );
  });
});
