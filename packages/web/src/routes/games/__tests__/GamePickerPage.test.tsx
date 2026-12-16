/**
 * Game picker: shared ScreenHeader, tier tabs, one cover per game with no group headings,
 * the high-priority first cover, and the 轮流讲故事 and 画画接龙 names. Navigation (create → config,
 * guide → guide) is unchanged.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';

import { TESTIDS } from '@/testids';
import { assetLog } from '@/utils/logger';

import { GamePickerPage } from '../GamePickerPage';

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

function renderPicker({
  purpose = 'create',
  entries = [`/games?purpose=${purpose}`],
  initialIndex = 0,
}: {
  purpose?: 'create' | 'guide';
  entries?: string[];
  initialIndex?: number;
} = {}) {
  const router = createMemoryRouter(
    [
      { path: '/games', Component: GamePickerPage },
      { path: '*', Component: LocationProbe },
    ],
    { initialEntries: entries, initialIndex },
  );
  render(<RouterProvider router={router} />);
}

async function openMiniTab() {
  await userEvent.click(screen.getByTestId(TESTIDS.gameModePickerTab('mini')));
}

describe('GamePickerPage', () => {
  describe('header and default tab', () => {
    it('renders the shared header with 主游戏 active', () => {
      renderPicker();

      expect(screen.getByTestId(TESTIDS.screenHeaderTitle)).toHaveTextContent('创建游戏');
      expect(screen.getByTestId(TESTIDS.gameModePickerTab('main'))).toHaveAttribute(
        'aria-selected',
        'true',
      );
      expect(screen.getByTestId(TESTIDS.gameModePickerTab('mini'))).toHaveAttribute(
        'aria-selected',
        'false',
      );
      expect(screen.getByTestId(TESTIDS.gameModePickerOption('werewolf'))).toBeInTheDocument();
      expect(screen.getByTestId(TESTIDS.gameModePickerOption('avalon'))).toBeInTheDocument();
      expect(
        screen.queryByTestId(TESTIDS.gameModePickerOption('storyrelay')),
      ).not.toBeInTheDocument();
    });

    it('returns to Home through the header back button', async () => {
      renderPicker({ entries: ['/', '/games?purpose=create'], initialIndex: 1 });

      const backButton = screen.getByRole('button', { name: '返回' });
      expect(backButton).toHaveClass('icon-button');
      await userEvent.click(backButton);

      expect(screen.getByTestId('location')).toHaveTextContent('/');
    });

    it('renders the guide title for the guide purpose', () => {
      renderPicker({ purpose: 'guide' });

      expect(screen.getByTestId(TESTIDS.screenHeaderTitle)).toHaveTextContent('选择游戏图鉴');
    });
  });

  describe('tier tabs', () => {
    it('switches to 小游戏 and hides the main games', async () => {
      renderPicker();
      await openMiniTab();

      expect(screen.getByTestId(TESTIDS.gameModePickerTab('mini'))).toHaveAttribute(
        'aria-selected',
        'true',
      );
      expect(screen.getByTestId(TESTIDS.gameModePickerOption('fibking'))).toBeInTheDocument();
      expect(screen.queryByTestId(TESTIDS.gameModePickerOption('toolbox'))).not.toBeInTheDocument();
      expect(
        screen.queryByTestId(TESTIDS.gameModePickerOption('werewolf')),
      ).not.toBeInTheDocument();
    });

    it('switches back to 主游戏', async () => {
      renderPicker();
      await openMiniTab();
      await userEvent.click(screen.getByTestId(TESTIDS.gameModePickerTab('main')));

      expect(screen.getByTestId(TESTIDS.gameModePickerOption('werewolf'))).toBeInTheDocument();
      expect(screen.queryByTestId(TESTIDS.gameModePickerOption('fibking'))).not.toBeInTheDocument();
    });
  });

  describe('covers', () => {
    it('lists the drawing games as two separate games with no group heading', async () => {
      renderPicker();
      await openMiniTab();

      expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /^你画我猜/ })).toHaveLength(1);
      expect(
        within(screen.getByTestId(TESTIDS.gameModePickerOption('pictionary'))).getByText(
          '画画接龙',
        ),
      ).toBeInTheDocument();
    });

    it('fetches only the first main cover at high priority', async () => {
      renderPicker();

      const priorities = (gameType: string) =>
        screen
          .getByTestId(TESTIDS.gameModePickerOption(gameType))
          .querySelector('img')
          ?.getAttribute('fetchpriority');
      expect(priorities('werewolf')).toBe('high');
      expect(priorities('avalon')).toBeNull();

      await openMiniTab();
      expect(priorities('drawguess')).toBeNull();
    });

    it('logs a cover that fails to load with its URL and shows the game icon instead', () => {
      const warn = vi.spyOn(assetLog, 'warn').mockImplementation(() => undefined);
      renderPicker();

      const option = screen.getByTestId(TESTIDS.gameModePickerOption('werewolf'));
      const cover = option.querySelector('img');
      if (cover === null) throw new Error('werewolf cover missing');
      const url = cover.getAttribute('src');
      fireEvent.error(cover);

      expect(warn).toHaveBeenCalledWith('Game cover failed to load; showing its icon', { url });
      expect(option.querySelector('img')).toBeNull();
      expect(option.querySelector('.game-cover[data-icon] svg')).not.toBeNull();
    });
  });

  describe('rename', () => {
    it('shows 轮流讲故事 instead of the old name', async () => {
      renderPicker();
      await openMiniTab();

      const row = screen.getByTestId(TESTIDS.gameModePickerOption('storyrelay'));
      expect(within(row).getByText('轮流讲故事')).toBeInTheDocument();
      expect(screen.queryByText('故事接龙')).not.toBeInTheDocument();
    });
  });

  describe('navigation', () => {
    it('opens the config create path for the selected game', async () => {
      renderPicker();

      await userEvent.click(screen.getByTestId(TESTIDS.gameModePickerOption('werewolf')));

      expect(screen.getByTestId('location')).toHaveTextContent('/game/werewolf/config/create');
    });

    it('opens the guide path for the selected game in guide mode', async () => {
      renderPicker({ purpose: 'guide' });
      await openMiniTab();

      await userEvent.click(screen.getByTestId(TESTIDS.gameModePickerOption('storyrelay')));

      expect(screen.getByTestId('location')).toHaveTextContent('/game/storyrelay/guide');
    });

    it('keeps party tools in the guide picker', async () => {
      renderPicker({ purpose: 'guide' });
      await openMiniTab();

      await userEvent.click(screen.getByTestId(TESTIDS.gameModePickerOption('toolbox')));
      expect(screen.getByTestId('location')).toHaveTextContent('/game/toolbox/guide');
    });
  });
});
