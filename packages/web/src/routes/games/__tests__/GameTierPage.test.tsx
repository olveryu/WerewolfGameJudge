/**
 * A tier's shelf of the game picker: the tier's title, its games as boxes in catalog order, the
 * first cover at high priority, a cover that fails falling back to the game's icon (logged), a box
 * opening its game's configuration or guide, and Back returning to the entry page. An unknown tier
 * fails fast in its parser (gamePicker.test.ts).
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';

import { TESTIDS } from '@/testids';
import { assetLog } from '@/utils/logger';

import { GameTierPage } from '../GameTierPage';

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

function renderShelf(path: string, entries: string[] = [path]) {
  const router = createMemoryRouter(
    [
      { path: '/games/:tier', Component: GameTierPage },
      { path: '*', Component: LocationProbe },
    ],
    { initialEntries: entries, initialIndex: entries.length - 1 },
  );
  render(<RouterProvider router={router} />);
}

const BOX_TESTID_PREFIX = TESTIDS.gameModePickerOption('');

function boxOrder(): string[] {
  return screen
    .getAllByTestId(new RegExp(`^${BOX_TESTID_PREFIX}`))
    .map((box) => String(box.getAttribute('data-testid')).slice(BOX_TESTID_PREFIX.length));
}

function cover(gameType: string): HTMLImageElement | null {
  return screen
    .getByTestId(TESTIDS.gameModePickerOption(gameType))
    .querySelector<HTMLImageElement>('img.game-box-cover');
}

describe('GameTierPage', () => {
  it('shows the main games, werewolf alone on the top shelf', () => {
    renderShelf('/games/main?purpose=create');

    expect(screen.getByTestId(TESTIDS.screenHeaderTitle)).toHaveTextContent('主游戏');
    expect(boxOrder()).toEqual(['werewolf', 'avalon', 'secrethitler']);
    expect(
      screen.getByTestId(TESTIDS.gameModePickerOption('werewolf')).querySelector('.game-box'),
    ).toHaveAttribute('data-size', 'hero');
  });

  it('shows the mini games to create without the party tools, and with them to read', () => {
    renderShelf('/games/mini?purpose=create');
    expect(screen.getByTestId(TESTIDS.screenHeaderTitle)).toHaveTextContent('小游戏');
    expect(boxOrder()).toHaveLength(8);
    expect(boxOrder()).not.toContain('toolbox');
  });

  it('lists the nine mini games of the guide in catalog order', () => {
    renderShelf('/games/mini?purpose=guide');

    expect(boxOrder()).toEqual([
      'drawguess',
      'fibking',
      'pictionary',
      'undercover',
      'storyrelay',
      'spotmatch',
      'decrypto',
      'toolbox',
      'drawbluff',
    ]);
  });

  it('names each box once, its spine hidden from screen readers', () => {
    renderShelf('/games/mini?purpose=create');

    expect(screen.getByRole('button', { name: '轮流讲故事' })).toBeInTheDocument();
    expect(screen.queryByText('故事接龙')).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId(TESTIDS.gameModePickerOption('pictionary'))).getAllByText(
        '画画接龙',
      ),
    ).toHaveLength(2);
  });

  it('fetches only the first main cover at high priority', () => {
    renderShelf('/games/main?purpose=create');

    expect(cover('werewolf')).toHaveAttribute('fetchpriority', 'high');
    expect(cover('avalon')).not.toHaveAttribute('fetchpriority');
  });

  it('logs a cover that fails to load with its URL and shows the game icon instead', () => {
    const warn = vi.spyOn(assetLog, 'warn').mockImplementation(() => undefined);
    renderShelf('/games/main?purpose=create');

    const failing = cover('werewolf');
    if (failing === null) throw new Error('[FAIL-FAST] The werewolf box has no cover');
    const url = failing.getAttribute('src');
    fireEvent.error(failing);

    expect(warn).toHaveBeenCalledWith('Game cover failed to load; showing its icon', { url });
    const box = screen.getByTestId(TESTIDS.gameModePickerOption('werewolf'));
    expect(box.querySelector('.game-box-cover[data-icon] svg')).not.toBeNull();
  });

  it('opens the configuration of the chosen game', async () => {
    renderShelf('/games/main?purpose=create');

    await userEvent.click(screen.getByTestId(TESTIDS.gameModePickerOption('werewolf')));

    expect(screen.getByTestId('location')).toHaveTextContent('/game/werewolf/config/create');
  });

  it('opens the guide of the chosen game, party tools included', async () => {
    renderShelf('/games/mini?purpose=guide');

    await userEvent.click(screen.getByTestId(TESTIDS.gameModePickerOption('toolbox')));

    expect(screen.getByTestId('location')).toHaveTextContent('/game/toolbox/guide');
  });

  it('returns to the entry page through the header back button', async () => {
    renderShelf('/games/mini?purpose=guide', ['/games?purpose=guide', '/games/mini?purpose=guide']);

    await userEvent.click(screen.getByRole('button', { name: '返回' }));

    expect(screen.getByTestId('location')).toHaveTextContent('/games?purpose=guide');
  });
});
