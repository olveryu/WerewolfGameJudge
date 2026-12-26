/** The shared settings dialog as this game configures it: pack tiles and a scoped save. */
import type {
  ForeheadCommand,
  ForeheadState,
  ForeheadView,
} from '@game-judge/game-engine/games/forehead/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

import { useAuthContext } from '@/contexts/AuthContext';
import { createGameConfigDefiner } from '@/features/room/config/createGameConfigScreen';
import { gameConfigFrame } from '@/games/model/defineClientGameModule';
import {
  buildForeheadTestLobby,
  startForeheadTestGame,
  viewForeheadAs,
  voidForeheadTestGame,
} from '@/test-utils/foreheadState';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import { successfulRoomCommand } from '@/test-utils/roomCommand';
import { TESTIDS } from '@/testids';

import { foreheadHome } from '../../home';
import { defineForeheadConfig } from '../../module';

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: vi.fn() }));
vi.mock('@/contexts/ServiceContext', () => ({
  useServices: () => ({ roomCreator: { createRoom: vi.fn() } }),
}));

const ConfigScreen = defineForeheadConfig(
  createGameConfigDefiner<'forehead', ForeheadView, ForeheadCommand>(
    'forehead',
    gameConfigFrame(foreheadHome.mode),
  ),
);

function renderDialog(state: ForeheadState) {
  const view = viewForeheadAs(state, 'host');
  const session = createFakeRoomLink<ForeheadView, ForeheadCommand>(
    readyLinkSnapshot(testIdentity('forehead', { roomCode: '1234' }), createRoomSnapshot(view, 1)),
    async () => successfulRoomCommand(view),
  );
  const onClose = vi.fn();
  vi.mocked(useAuthContext).mockReturnValue({
    user: { id: 'host' },
  } as ReturnType<typeof useAuthContext>);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/room/1234']}>
        <ConfigScreen session={session} dialog={{ roomCode: '1234', open: true, onClose }} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { session, onClose };
}

/** A room of test seats: only a host who does not play can remove everyone, which voids a game. */
const testSeatLobby = () => buildForeheadTestLobby({ humans: 0 });

beforeEach(() => {
  localStorage.clear();
});

it('ticks one or several packs and saves them for this lobby', async () => {
  const user = userEvent.setup();
  // A lobby after a void game: the save names the game the host is looking at, not the first one.
  const lobby = voidForeheadTestGame(startForeheadTestGame(testSeatLobby()));
  const { session, onClose } = renderDialog(lobby);
  const packs = screen.getByRole('group', { name: '词库' });
  const tile = (name: string) => within(packs).getByRole('checkbox', { name });
  expect(within(packs).getAllByRole('checkbox')).toEqual([
    tile('动物'),
    tile('日常物件'),
    tile('职业'),
  ]);
  expect(tile('动物')).toBeChecked();
  expect(tile('职业')).toHaveAccessibleDescription('36 张');
  expect(tile('职业').closest('label')?.querySelector('img')).toHaveAttribute(
    'src',
    expect.stringMatching(/J02/),
  );
  expect(screen.getByText('共 4 人 · 1 个词库，共 36 张')).toBeInTheDocument();

  // Not one pack left: the form says so and cannot be saved.
  await user.click(tile('动物'));
  expect(screen.getByTestId(TESTIDS.gameConfigFieldIssue('forehead', 'themes'))).toHaveTextContent(
    '至少选择一个词库',
  );
  expect(screen.getByTestId(TESTIDS.gameConfigSubmit('forehead'))).toBeDisabled();
  await user.click(tile('职业'));
  await user.click(tile('动物'));
  expect(screen.getByText('共 4 人 · 2 个词库，共 72 张')).toBeInTheDocument();

  await user.click(screen.getByTestId(TESTIDS.gameConfigSubmit('forehead')));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(session.dispatch).toHaveBeenCalledExactlyOnceWith(
    {
      type: 'forehead.config.update',
      gameSequence: lobby.gameSequence,
      expectedPhase: 'lobby',
      config: { ...lobby.config, themes: ['animals', 'jobs'] },
    },
    expect.objectContaining({ controlledSeat: null }),
  );
});

it('cannot save once the game has started', () => {
  const lobby = buildForeheadTestLobby();
  const { session, onClose } = renderDialog(lobby);
  act(() =>
    session.publishRoom(
      createRoomSnapshot(viewForeheadAs(startForeheadTestGame(lobby), 'host'), 2),
    ),
  );
  expect(screen.getByTestId(TESTIDS.gameConfigSubmit('forehead'))).toBeDisabled();
  expect(session.dispatch).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it('rejects an old draft when the first snapshot after reconnect is a newer lobby', async () => {
  const user = userEvent.setup();
  const lobby = testSeatLobby();
  const { session } = renderDialog(lobby);
  await user.click(screen.getByRole('checkbox', { name: '职业' }));
  expect(screen.getByTestId(TESTIDS.gameConfigSubmit('forehead'))).toBeEnabled();

  const nextLobby = voidForeheadTestGame(
    startForeheadTestGame({ ...lobby, config: { ...lobby.config, themes: ['objects'] } }),
  );
  // This client missed the entire intervening game while it was in the background.
  act(() => session.publishRoom(createRoomSnapshot(viewForeheadAs(nextLobby, 'host'), 20)));
  expect(screen.getByText('房间已进入新一局，请重新打开设置。')).toBeInTheDocument();
  const save = screen.getByTestId(TESTIDS.gameConfigSubmit('forehead'));
  expect(save).toBeDisabled();
  await user.click(save);
  expect(session.dispatch).not.toHaveBeenCalled();
});
