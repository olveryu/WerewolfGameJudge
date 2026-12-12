/**
 * ToolboxConfigScreen in a room's settings dialog: the dialog form renders no page title and takes
 * no page focus (docs/DESIGN.md「Page changes」).
 */
import {
  DEFAULT_TOOLBOX_CONFIG,
  projectToolboxStateForUser,
  toolboxEngine,
  type ToolboxPublicCommand,
  type ToolboxView,
} from '@game-judge/game-engine/games/toolbox/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

import { useAuthContext } from '@/contexts/AuthContext';
import { expectNoPageTitleIn, requestHostPageFocus } from '@/test-utils/dialogPageTitle';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import { successfulRoomCommand } from '@/test-utils/roomCommand';

import { ToolboxConfigScreen } from '../ToolboxConfigScreen';

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: vi.fn() }));
vi.mock('@/contexts/ServiceContext', () => ({
  useServices: () => ({ roomCreator: { createRoom: vi.fn() } }),
}));

it('renders no page title in the settings dialog and takes no page focus', async () => {
  const state = toolboxEngine.createInitialState(
    { config: DEFAULT_TOOLBOX_CONFIG, hostProfile: { displayName: '房主' } },
    { roomCode: '2468', hostUserId: 'host', commandId: 'create', nowMs: 1000 },
  );
  const view = projectToolboxStateForUser(state, 'host');
  const session = createFakeRoomLink<ToolboxView, ToolboxPublicCommand>(
    readyLinkSnapshot(testIdentity('toolbox', { roomCode: '2468' }), createRoomSnapshot(view, 1)),
    () => Promise.resolve(successfulRoomCommand(view)),
  );
  vi.mocked(useAuthContext).mockReturnValue({
    user: { id: 'host' },
  } as ReturnType<typeof useAuthContext>);
  requestHostPageFocus();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/room/2468']}>
        <ToolboxConfigScreen
          session={session}
          dialog={{ roomCode: '2468', open: true, onClose: vi.fn() }}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await expectNoPageTitleIn(() => screen.findByRole('dialog'));
});
