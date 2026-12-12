import {
  DEFAULT_STORY_RELAY_CONFIG,
  STORY_RELAY_CONFIG_SCHEMA,
  type StoryRelayCommand,
  type StoryRelayConfig,
  storyRelayEngine,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

import { useAuthContext } from '@/contexts/AuthContext';
import { createGameConfigDefiner } from '@/features/room/config/createGameConfigScreen';
import { parseStoryRelayConfigRouteParams } from '@/games/storyrelay/navigation/storyRelayGameNavigation';
import type { DispatchOutcome } from '@/platform/realtime/types';
import { expectNoPageTitleIn, requestHostPageFocus } from '@/test-utils/dialogPageTitle';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import { successfulRoomCommand } from '@/test-utils/roomCommand';
import { TESTIDS } from '@/testids';

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: vi.fn() }));
vi.mock('@/contexts/ServiceContext', () => ({
  useServices: () => ({ roomCreator: { createRoom: vi.fn() } }),
}));

const ConfigScreen = createGameConfigDefiner<'storyrelay', StoryRelayState, StoryRelayCommand>(
  'storyrelay',
  '轮流讲故事',
)({
  schema: STORY_RELAY_CONFIG_SCHEMA,
  parseRouteParams: parseStoryRelayConfigRouteParams,
  readConfig: (state) => (state.phase === 'lobby' ? state.config : null),
  buildUpdateCommand: (config) => ({ type: 'storyrelay.config.update', config }),
  getFailureMessage: () => '保存失败',
  creationLabel: '创建房间',
});

function renderDialog(
  config: StoryRelayConfig,
  sent: (state: StoryRelayState) => Promise<DispatchOutcome<StoryRelayState>> = (state) =>
    Promise.resolve(successfulRoomCommand(state)),
) {
  const state = storyRelayEngine.createInitialState(config, {
    roomCode: '2468',
    hostUserId: 'host',
    commandId: 'create',
    nowMs: 1000,
  });
  const session = createFakeRoomLink<StoryRelayState, StoryRelayCommand>(
    readyLinkSnapshot(
      testIdentity('storyrelay', { roomCode: '2468' }),
      createRoomSnapshot(state, 1),
    ),
    () => sent(state),
  );
  const onClose = vi.fn();
  vi.mocked(useAuthContext).mockReturnValue({
    user: { id: 'host' },
  } as ReturnType<typeof useAuthContext>);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/room/2468']}>
        <ConfigScreen session={session} dialog={{ roomCode: '2468', open: true, onClose }} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { state, session, onClose };
}

it('saves settings in the existing room and closes the dialog', async () => {
  const { session, onClose } = renderDialog(DEFAULT_STORY_RELAY_CONFIG);
  fireEvent.click(screen.getByTestId(TESTIDS.gameConfigSubmit('storyrelay')));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(session.dispatch).toHaveBeenCalledOnce();
});

it('retains the dialog and prevents saving after host authority changes', () => {
  const { session, state, onClose } = renderDialog(DEFAULT_STORY_RELAY_CONFIG);
  act(() => session.publishRoom(createRoomSnapshot({ ...state, hostUserId: 'other' }, 2)));
  expect(screen.getByRole('dialog', { name: '房间设置' })).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent('房间状态或权限已变化');
  expect(screen.getByTestId(TESTIDS.gameConfigSubmit('storyrelay'))).toBeDisabled();
  expect(session.dispatch).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it("restores the room's saved config from the shared 「重置配置」 key", () => {
  const saved = DEFAULT_STORY_RELAY_CONFIG.numberOfPlayers + 2;
  const { session } = renderDialog({ ...DEFAULT_STORY_RELAY_CONFIG, numberOfPlayers: saved });
  const players = screen.getByTestId(TESTIDS.gameConfigField('storyrelay', 'numberOfPlayers'));
  expect(players).toHaveValue(String(saved));
  fireEvent.click(
    screen.getByTestId(TESTIDS.gameConfigFieldIncrement('storyrelay', 'numberOfPlayers')),
  );
  fireEvent.change(players, { target: { value: '4' } });
  expect(players).toHaveValue('4');
  const reset = screen.getByTestId(TESTIDS.gameConfigReset('storyrelay'));
  expect(reset).toHaveAccessibleName('重置配置');
  fireEvent.click(reset);
  expect(players).toHaveValue(String(saved));
  expect(session.dispatch).not.toHaveBeenCalled();
});

it('freezes the fields and the reset key while the save runs, and thaws them after', async () => {
  let settle: () => void = () => {
    throw new Error('the save has not been sent');
  };
  const pending = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const { session, onClose } = renderDialog(DEFAULT_STORY_RELAY_CONFIG, (state) =>
    pending.then(() => successfulRoomCommand(state)),
  );
  const frozen = () => [
    screen.getByTestId(TESTIDS.gameConfigField('storyrelay', 'numberOfPlayers')),
    screen.getByTestId(TESTIDS.gameConfigFieldIncrement('storyrelay', 'numberOfPlayers')),
    screen.getByTestId(TESTIDS.gameConfigReset('storyrelay')),
  ];
  for (const key of frozen()) expect(key).toBeEnabled();

  fireEvent.click(screen.getByTestId(TESTIDS.gameConfigSubmit('storyrelay')));

  await waitFor(() => expect(session.dispatch).toHaveBeenCalledOnce());
  for (const key of frozen()) expect(key).toBeDisabled();
  expect(screen.getByTestId(TESTIDS.gameConfigSubmit('storyrelay'))).toHaveAttribute(
    'aria-busy',
    'true',
  );

  await act(async () => settle());
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
});

it('renders no page title in the dialog and takes no page focus', async () => {
  requestHostPageFocus();
  renderDialog(DEFAULT_STORY_RELAY_CONFIG);
  await expectNoPageTitleIn(() => screen.findByRole('dialog', { name: '房间设置' }));
});
