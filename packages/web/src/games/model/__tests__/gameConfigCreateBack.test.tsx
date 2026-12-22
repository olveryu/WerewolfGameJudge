/**
 * A new room's configuration page opened without history (a shared or reloaded link): its header's
 * Back goes to where the game's creation entry lives (gameConfigCreateParentPath), a tier's shelf
 * of the game picker, or Home for a game Home creates directly. Covered for the schema page
 * (createGameConfigScreen, through defineClientGameModule's gameConfigFrame) and for the party
 * tools' own page; werewolf's flow is covered in WerewolfConfigFlowScreen.test.tsx.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';

import { useAuthContext } from '@/contexts/AuthContext';
import { createAvalonClientModule } from '@/games/avalon/module';
import { createDrawGuessClientModule } from '@/games/drawguess/module';
import type { ClientGameModuleDependencies } from '@/games/model/ClientGameModule';
import { createToolboxClientModule } from '@/games/toolbox/module';
import type { RoomLinkFactory } from '@/platform/realtime/RoomLinkFactory';
import { AudioService } from '@/services/infra/AudioService';
import { createFakeRoomLink, idleLinkSnapshot } from '@/test-utils/linkSnapshot';
import { TESTIDS } from '@/testids';

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: vi.fn() }));
vi.mock('@/contexts/ServiceContext', () => ({
  useServices: () => ({ roomCreator: { createRoom: vi.fn() } }),
}));

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

const roomLinks: RoomLinkFactory = {
  create: () => createFakeRoomLink(idleLinkSnapshot()),
  releaseOutside: vi.fn(),
};
const dependencies: ClientGameModuleDependencies = {
  roomLinks,
  audioService: new AudioService(),
};

beforeEach(() => {
  vi.mocked(useAuthContext).mockReturnValue({
    user: { id: 'host' },
  } as ReturnType<typeof useAuthContext>);
});

it.each([
  {
    gameType: 'drawguess',
    createModule: createDrawGuessClientModule,
    parent: '/games/mini?purpose=create',
  },
  {
    gameType: 'avalon',
    createModule: createAvalonClientModule,
    parent: '/games/main?purpose=create',
  },
  { gameType: 'toolbox', createModule: createToolboxClientModule, parent: '/' },
] as const)(
  'leaves $gameType configuration opened without history for $parent',
  async ({ gameType, createModule, parent }) => {
    const { Screen } = createModule(dependencies).navigation.config;
    const router = createMemoryRouter(
      [
        { path: '/game/:gameType/config/:mode/:roomCode?', Component: Screen },
        { path: '*', Component: LocationProbe },
      ],
      { initialEntries: [`/game/${gameType}/config/create`] },
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    await userEvent.click(await screen.findByTestId(TESTIDS.configBackButton));

    expect((await screen.findByTestId('location')).textContent).toBe(parent);
  },
);
