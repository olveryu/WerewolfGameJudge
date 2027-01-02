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
import { isRelayFieldVisible } from '@/features/room/model/RoomGameSetting';
import { gameConfigFrame } from '@/games/model/defineClientGameModule';
import { storyRelayHome } from '@/games/storyrelay/home';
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
  gameConfigFrame(storyRelayHome.mode),
)({
  schema: STORY_RELAY_CONFIG_SCHEMA,
  roomImages: null,
  isFieldVisible: isRelayFieldVisible,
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

it('hides but preserves the bank preference across free mode', async () => {
  const { session } = renderDialog({ ...DEFAULT_STORY_RELAY_CONFIG, includesAdultWords: true });
  const adult = TESTIDS.gameConfigField('storyrelay', 'includesAdultWords');
  expect(screen.getByTestId(adult)).toBeVisible();
  fireEvent.click(screen.getByRole('radio', { name: '自由出题' }));
  expect(screen.queryByTestId(adult)).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: '离谱' }));
  expect(screen.getByTestId(adult)).toBeVisible();
  fireEvent.click(screen.getByTestId(TESTIDS.gameConfigSubmit('storyrelay')));
  await waitFor(() => expect(session.dispatch).toHaveBeenCalledOnce());
  expect(session.dispatch.mock.calls[0]?.[0]).toMatchObject({
    config: { wordSource: 'absurd', includesAdultWords: true },
  });
});

it('keeps an immediate handoff distinct from an unlimited leg', async () => {
  const { session, onClose } = renderDialog(DEFAULT_STORY_RELAY_CONFIG);
  fireEvent.click(screen.getByRole('button', { name: '每棒间隔 0 秒' }));
  fireEvent.click(screen.getByRole('button', { name: '揭晓后停留 7 秒' }));
  fireEvent.click(screen.getByTestId(TESTIDS.gameConfigSubmit('storyrelay')));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(session.dispatch.mock.calls[0]?.[0]).toMatchObject({
    config: {
      stageLimitSeconds: null,
      transitionDurationSeconds: 0,
      galleryItemDurationSeconds: 7,
    },
  });
});

it('saves the enabled leg limit in the existing room and closes the dialog', async () => {
  const { session, onClose } = renderDialog(DEFAULT_STORY_RELAY_CONFIG);
  fireEvent.click(screen.getByRole('button', { name: '每棒限时 60 秒' }));
  fireEvent.click(screen.getByRole('button', { name: '每棒间隔 7 秒' }));
  fireEvent.click(screen.getByTestId(TESTIDS.gameConfigSubmit('storyrelay')));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(session.dispatch).toHaveBeenCalledOnce();
  expect(session.dispatch.mock.calls[0]?.[0]).toMatchObject({
    config: { stageLimitSeconds: 60, transitionDurationSeconds: 7 },
  });
});

it('retains the dialog and prevents saving after host authority changes', () => {
  const { session, state, onClose } = renderDialog(DEFAULT_STORY_RELAY_CONFIG);
  act(() => session.publishRoom(createRoomSnapshot({ ...state, hostUserId: 'other' }, 2)));
  expect(screen.getByRole('dialog', { name: '房间设置' })).toBeVisible();
  expect(screen.getByRole('status', { name: '' })).toHaveTextContent('房间状态或权限已变化');
  expect(screen.getByTestId(TESTIDS.gameConfigSubmit('storyrelay'))).toBeDisabled();
  expect(session.dispatch).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it('freezes the fields while the save runs, and thaws them after', async () => {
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
