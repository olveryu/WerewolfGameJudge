/**
 * A tier's shelf of the game picker: the tier's title, its games as boxes in catalog order, each
 * box a key named by its game around a decorative picture, the first picture at high priority, a
 * picture that fails logged with its URL, a box opening its game's configuration or guide, and
 * Back returning to the entry page. An unknown tier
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

function picture(gameType: string): HTMLImageElement {
  const image = screen
    .getByTestId(TESTIDS.gameModePickerOption(gameType))
    .querySelector<HTMLImageElement>('img.game-box-art');
  if (image === null) throw new Error(`[FAIL-FAST] The ${gameType} box has no picture`);
  return image;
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

  it('shows the mini games to create, including Forehead', async () => {
    renderShelf('/games/mini?purpose=create');
    expect(screen.getByTestId(TESTIDS.screenHeaderTitle)).toHaveTextContent('小游戏');
    expect(boxOrder()).toHaveLength(9);
    expect(boxOrder()).not.toContain('toolbox');
    await userEvent.click(screen.getByRole('button', { name: '猜猜我是谁' }));
    await userEvent.click(await screen.findByRole('link', { name: '选择' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/game/forehead/config/create');
  });

  it('lists the ten mini games of the guide in catalog order', () => {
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
      'forehead',
    ]);
  });

  it('names each box by its game alone, its picture decoration', () => {
    renderShelf('/games/mini?purpose=create');

    const box = screen.getByRole('button', { name: '轮流讲故事' });
    expect(box).toHaveAttribute('data-testid', TESTIDS.gameModePickerOption('storyrelay'));
    expect(box.textContent).toBe('');
    expect(picture('storyrelay')).toHaveAttribute('alt', '');
  });

  it('shows each box at its own picture, sized for its shelf', () => {
    renderShelf('/games/main?purpose=create');

    for (const gameType of ['werewolf', 'avalon']) {
      const image = picture(gameType);
      expect(image.getAttribute('srcset')).toMatch(
        new RegExp(`${gameType}-440\\.webp 440w, .*${gameType}-880\\.webp 880w$`),
      );
      expect(Number(image.getAttribute('width'))).toBeGreaterThan(0);
      expect(Number(image.getAttribute('height'))).toBeGreaterThan(0);
    }
    expect(picture('werewolf').getAttribute('sizes')).toBe('calc(min(100vw, 600px) - 100px)');
    expect(picture('avalon').getAttribute('sizes')).toMatch(/^\(width < 354px\) /);
  });

  it('fetches only the first main picture at high priority', () => {
    renderShelf('/games/main?purpose=create');

    expect(picture('werewolf')).toHaveAttribute('fetchpriority', 'high');
    expect(picture('avalon')).not.toHaveAttribute('fetchpriority');
  });

  it('logs a picture that fails to load with its game and URL', () => {
    const error = vi.spyOn(assetLog, 'error').mockImplementation(() => undefined);
    renderShelf('/games/main?purpose=create');

    const failing = picture('werewolf');
    // jsdom does not pick from srcset: the candidate a browser chose stands in.
    const url = '/assets/werewolf-880.webp';
    Object.defineProperty(failing, 'currentSrc', { value: url });
    fireEvent.error(failing);

    expect(error).toHaveBeenCalledWith('Game box art failed to load', { name: '狼人杀', url });
  });

  it('opens the configuration of the chosen game', async () => {
    renderShelf('/games/main?purpose=create');

    await userEvent.click(screen.getByTestId(TESTIDS.gameModePickerOption('werewolf')));
    const actions = within(await screen.findByRole('dialog', { name: '狼人杀' }));
    await userEvent.click(actions.getByRole('link', { name: '选择' }));

    expect(screen.getByTestId('location')).toHaveTextContent('/game/werewolf/config/create');
  });

  it('opens gameplay for the current box rather than a previously dismissed choice', async () => {
    renderShelf('/games/main?purpose=create');
    await userEvent.click(screen.getByRole('button', { name: '狼人杀' }));
    await userEvent.click(await screen.findByRole('button', { name: '关闭' }));
    await userEvent.click(await screen.findByRole('button', { name: '阿瓦隆' }));
    const actions = within(await screen.findByRole('dialog', { name: '阿瓦隆' }));
    await userEvent.click(actions.getByRole('link', { name: '玩法' }));
    expect(await screen.findByTestId('location')).toHaveTextContent('/game/avalon/guide');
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
