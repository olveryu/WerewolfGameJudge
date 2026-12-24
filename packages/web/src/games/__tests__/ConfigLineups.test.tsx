import { DEFAULT_AVALON_CONFIG } from '@game-judge/game-engine/games/avalon/public';
import { DEFAULT_SECRETHITLER_CONFIG } from '@game-judge/game-engine/games/secrethitler/public';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AvalonBoardPreview } from '@/games/avalon/screens/AvalonBoardPreview';
import { FibLineup } from '@/games/fibking/components/FibLineup';
import { SecrethitlerLineup } from '@/games/secrethitler/components/SecrethitlerLineup';
import { UndercoverLineup } from '@/games/undercover/components/UndercoverLineup';

it.each([
  {
    lineup: <SecrethitlerLineup config={DEFAULT_SECRETHITLER_CONFIG} />,
    role: '希特勒',
    rule: '能识别普通法西斯',
  },
  {
    lineup: <FibLineup config={{ numberOfPlayers: 4, includesAdultWords: false }} />,
    role: '大聪明',
    rule: '找出真实释义',
  },
  {
    lineup: (
      <UndercoverLineup
        config={{ numberOfPlayers: 6, includesAdultWords: false, hasBlank: true }}
      />
    ),
    role: '白板',
    rule: '根据其他人的描述寻找线索',
  },
])('opens the public rules for $role without a dealt identity', async ({ lineup, role, rule }) => {
  render(lineup);
  await userEvent.click(screen.getByRole('button', { name: new RegExp(role) }));
  const card = await screen.findByRole('dialog', { name: role });
  expect(card).toHaveTextContent(rule);
  await userEvent.click(within(card).getByRole('button', { name: '关闭' }));
  await waitFor(() => expect(card).not.toBeInTheDocument());
});

it('opens either duplicate and updates the five quest sizes and Lady note with the board', async () => {
  const { rerender } = render(
    <AvalonBoardPreview config={{ ...DEFAULT_AVALON_CONFIG, numberOfPlayers: 6 }} />,
  );
  const rounds = () =>
    within(screen.getByRole('list', { name: '任务人数' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent);
  expect(rounds()).toEqual(['第1轮2人', '第2轮3人', '第3轮4人', '第4轮3人', '第5轮4人']);
  expect(screen.getByText('每轮有 1 张失败牌就失败')).toBeVisible();
  expect(screen.queryByText('湖中仙女')).not.toBeInTheDocument();
  const loyalists = screen.getAllByRole('button', { name: '忠臣' });
  expect(loyalists).toHaveLength(2);
  for (const button of loyalists) {
    button.focus();
    await userEvent.keyboard('{Enter}');
    const card = await screen.findByRole('dialog', { name: '忠臣' });
    expect(card).toHaveTextContent('靠推理和投票帮助好人完成任务');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(card).not.toBeInTheDocument());
  }
  rerender(<AvalonBoardPreview config={{ ...DEFAULT_AVALON_CONFIG, numberOfPlayers: 7 }} />);
  expect(rounds()[3]).toBe('第4轮4人需2败');
  expect(screen.queryByText('湖中仙女')).not.toBeInTheDocument();
  rerender(<AvalonBoardPreview config={{ ...DEFAULT_AVALON_CONFIG, numberOfPlayers: 9 }} />);
  expect(rounds()).toEqual(['第1轮3人', '第2轮4人', '第3轮4人', '第4轮5人需2败', '第5轮5人']);
  expect(screen.getByText('湖中仙女')).toBeVisible();
  expect(screen.getByText(/若还要继续做任务/)).toBeVisible();
  expect(screen.getByText(/查验后，令牌交给被查验者/)).toBeVisible();
});

it.each([
  [5, 3, '政策预览', '私下查看牌堆顶的 3 张'],
  [6, 2, '没有总统权力', '本格只累计政策'],
  [7, 2, '调查', '不能区分希特勒和普通法西斯'],
  [8, 3, '特别选举', '回到发起特别选举的总统的下一位存活玩家'],
  [9, 1, '调查', '从未被调查过'],
  [10, 5, '处决', '总统拒绝：总理必须施行其中一张，本届不能再提否决。'],
  [10, 6, '法西斯阵营立即获胜', '游戏结束'],
] as const)(
  'explains the %i-player board at fascist space %i',
  async (numberOfPlayers, slot, effect, rule) => {
    render(<SecrethitlerLineup config={{ ...DEFAULT_SECRETHITLER_CONFIG, numberOfPlayers }} />);
    const button = screen.getByRole('button', { name: new RegExp(`法西斯政策第${slot}张`) });
    expect(button).not.toHaveAccessibleName(/已施行|未施行/);
    await userEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: `法西斯政策 ${slot}` });
    expect(dialog).toHaveTextContent(effect);
    expect(dialog).toHaveTextContent(rule);
  },
);
