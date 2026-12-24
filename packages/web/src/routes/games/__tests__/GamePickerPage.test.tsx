/**
 * The game picker's entry page: the shared header, one box per tier named with how many games it
 * opens (counted from the catalog) and that count printed on its shelf's board, the first box's
 * picture at high priority, a box opening its tier's shelf, and Back returning to Home.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';

import { gamePickerOptions } from '@/features/navigation/model/gamePicker';
import { TESTIDS } from '@/testids';
import { assetLog } from '@/utils/logger';

import { GamePickerPage } from '../GamePickerPage';

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

function renderEntry({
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

function entryArt(tier: 'main' | 'mini'): HTMLImageElement {
  const art = screen
    .getByTestId(TESTIDS.gamePickerEntryBox(tier))
    .querySelector<HTMLImageElement>('img.game-box-art');
  if (art === null) throw new Error(`[FAIL-FAST] The ${tier} entry box has no art`);
  return art;
}

describe('GamePickerPage', () => {
  it('keeps guide choices on individual games, not the creation header', () => {
    renderEntry();
    expect(screen.getByRole('heading', { name: '创建游戏' })).toBeVisible();
    expect(screen.queryByRole('button', { name: '游戏图鉴' })).not.toBeInTheDocument();
  });

  it.each([
    ['create', '创建游戏'],
    ['guide', '选择游戏图鉴'],
  ] as const)('titles the %s picker %s', (purpose, title) => {
    renderEntry({ purpose });

    expect(screen.getByTestId(TESTIDS.screenHeaderTitle)).toHaveTextContent(title);
  });

  it.each(['create', 'guide'] as const)(
    'names each %s box with how many games its shelf holds',
    (purpose) => {
      renderEntry({ purpose });

      for (const [tier, label] of [
        ['main', '主游戏'],
        ['mini', '小游戏'],
      ] as const) {
        const count = gamePickerOptions(purpose, tier).length;
        expect(screen.getByRole('button', { name: `${label}，${count} 款` })).toHaveAttribute(
          'data-testid',
          TESTIDS.gamePickerEntryBox(tier),
        );
      }
    },
  );

  it('counts 3 main and 9 mini games to create, and 3 and 10 (with the party tools) to read', () => {
    expect(gamePickerOptions('create', 'main')).toHaveLength(3);
    expect(gamePickerOptions('create', 'mini')).toHaveLength(9);
    expect(gamePickerOptions('guide', 'main')).toHaveLength(3);
    expect(gamePickerOptions('guide', 'mini')).toHaveLength(10);
  });

  it.each(['create', 'guide'] as const)(
    "prints each %s shelf's count on its board, hidden from screen readers",
    (purpose) => {
      renderEntry({ purpose });

      for (const tier of ['main', 'mini'] as const) {
        const button = screen.getByTestId(TESTIDS.gamePickerEntryBox(tier));
        const label = button.querySelector('.game-cabinet-label');
        expect(label).toHaveTextContent(`${gamePickerOptions(purpose, tier).length} 款`);
        expect(label).toHaveAttribute('aria-hidden', 'true');
      }
    },
  );

  it('fetches only the main box picture at high priority, at the width it is laid out at', () => {
    renderEntry();

    expect(entryArt('main')).toHaveAttribute('fetchpriority', 'high');
    expect(entryArt('mini')).not.toHaveAttribute('fetchpriority');
    expect(entryArt('main').getAttribute('srcset')).toMatch(
      /main-440\.webp 440w, .*main-880\.webp 880w$/,
    );
    expect(entryArt('main').getAttribute('sizes')).toBe('calc(min(100vw, 600px) - 108px)');
    expect(entryArt('main')).toHaveAttribute('alt', '');
  });

  it('logs an entry picture that fails to load with its box and URL', () => {
    const error = vi.spyOn(assetLog, 'error').mockImplementation(() => undefined);
    renderEntry();

    const art = entryArt('mini');
    // jsdom does not pick from srcset: the candidate a browser chose stands in.
    const url = '/assets/mini-880.webp';
    Object.defineProperty(art, 'currentSrc', { value: url });
    fireEvent.error(art);

    expect(error).toHaveBeenCalledWith('Game box art failed to load', { name: '小游戏', url });
  });

  it.each([
    ['create', 'main'],
    ['create', 'mini'],
    ['guide', 'mini'],
  ] as const)('opens the %s %s shelf from its box', async (purpose, tier) => {
    renderEntry({ purpose });

    await userEvent.click(screen.getByTestId(TESTIDS.gamePickerEntryBox(tier)));

    expect(screen.getByTestId('location')).toHaveTextContent(`/games/${tier}?purpose=${purpose}`);
  });

  it('returns to Home through the header back button', async () => {
    renderEntry({ entries: ['/', '/games?purpose=create'], initialIndex: 1 });

    await userEvent.click(screen.getByRole('button', { name: '返回' }));

    expect(screen.getByTestId('location')).toHaveTextContent('/');
  });
});
