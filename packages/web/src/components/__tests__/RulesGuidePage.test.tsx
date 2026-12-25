/**
 * The rules page: the game's title over the shared layout on the page placement (with its cover),
 * going back Home, or up to the room it was opened from when entered directly.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

import { waitForTabsStarted } from '@/test-utils/arkTabs';
import { TESTIDS } from '@/testids';

import type { GameRulesDoc } from '../GameRules';
import { createRulesGuideScreen } from '../RulesGuidePage';

const DOC: GameRulesDoc = {
  gameType: 'undercover',
  title: '测试玩法',
  heading: '一句话标题',
  intro: '一句话讲清怎么玩。',
  facts: [{ label: '人数', value: '4–12 人' }],
  quickStart: {
    flow: {
      nodes: [
        { icon: 'eye-outline', title: '看词', note: ['全员确认'] },
        { icon: 'chatbubble-outline', title: '描述', note: ['轮流说'] },
        { icon: 'hand-left-outline', title: '投票', note: ['线下投'] },
        { icon: 'person-remove-outline', title: '揭晓', note: ['房主确认'] },
      ],
      loopFrom: 1,
      loop: ['未分胜负继续'],
    },
    perspectives: [
      { title: '平民', art: 'people-outline', rows: [['action', '要做', '找出卧底']] },
    ],
  },
  sections: [
    {
      title: '一局怎么玩',
      items: [{ icon: 'eye-outline', title: '看词', description: '私下看自己的词。' }],
    },
  ],
  notices: [],
};

function renderAt(path: string) {
  const Screen = createRulesGuideScreen(DOC);
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/game/:gameType/guide/:roomCode?" element={<Screen />} />
        <Route path="/" element={<p>首页</p>} />
        <Route path="/room/:roomCode" element={<p>房间</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('RulesGuidePage', () => {
  it('draws the doc under its title on the page placement, cover and tabs included', async () => {
    renderAt('/game/undercover/guide');
    await waitForTabsStarted();
    expect(screen.getByRole('heading', { name: '测试玩法' })).toBeInTheDocument();
    const root = screen.getByTestId(TESTIDS.gameGuideScreenRoot('undercover'));
    expect(root).toHaveAttribute('data-placement', 'page');
    expect(root.querySelector('img.game-rules-cover')).toHaveAttribute(
      'src',
      expect.stringContaining('game-art/undercover.webp'),
    );
    expect(screen.getByRole('tab', { name: '快速上手' })).toHaveAttribute('aria-selected', 'true');
  });

  it('goes back Home when entered directly', () => {
    renderAt('/game/undercover/guide');
    fireEvent.click(screen.getByTestId(TESTIDS.gameGuideBackButton));
    expect(screen.getByText('首页')).toBeInTheDocument();
  });

  it('goes up to the room it was opened from when entered directly', () => {
    renderAt('/game/undercover/guide/1234');
    fireEvent.click(screen.getByTestId(TESTIDS.gameGuideBackButton));
    expect(screen.getByText('房间')).toBeInTheDocument();
  });

  it('names its screen by game for React tooling', () => {
    expect(createRulesGuideScreen(DOC).displayName).toBe('RulesGuideScreen(undercover)');
  });
});
