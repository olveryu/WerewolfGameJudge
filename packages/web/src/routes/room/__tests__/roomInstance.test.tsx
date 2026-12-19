import { REALTIME_CLOSE_CODE } from '@game-judge/game-engine/platform/realtime/closeCodes';
import { parseClientFrame } from '@game-judge/game-engine/platform/realtime/protocol';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useNavigate } from 'react-router';

import { RoomLinkScope } from '@/app/AppRoot';
import { recordPageTransitions } from '@/app/pageTransition';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import { useAutoShowRoomShareQr } from '@/features/room/controllers/useAutoShowRoomShareQr';
import type { RoomRecord } from '@/features/room/model/RoomDirectory';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import {
  enterKnownRoom,
  replaceWithCreatedRoom,
  returnToActiveRoom,
} from '@/features/room/navigation/roomFlowNavigation';
import { getRecentRooms } from '@/features/room/services/recentRooms';
import { JoinRoomDialog } from '@/routes/home/JoinRoomDialog';
import { createFakeRoomLink, idleLinkSnapshot, readyLinkSnapshot } from '@/test-utils/linkSnapshot';
import {
  closeAllLinks,
  createLinkHarness,
  IDENTITY,
  type LinkHarness,
  snapshotAt,
  type TestCommand,
  type TestState,
} from '@/test-utils/roomLink';
import { TESTIDS } from '@/testids';

import { RoomPage } from '../RoomPage';

const a = { ...IDENTITY.room, createdAt: new Date(0) };
const b = { ...a, roomId: 'replacement' };
const getRoom = vi.fn<() => Promise<RoomRecord | null>>();
const openShare = vi.fn();
function makeLink() {
  const session = createFakeRoomLink<TestState, TestCommand>(idleLinkSnapshot());
  session.connect.mockImplementation(async (identity) => {
    session.publish(readyLinkSnapshot(identity, snapshotAt(1)));
  });
  session.close.mockImplementation(() => session.publish(idleLinkSnapshot()));
  return session;
}
let link = makeLink();
let harness: LinkHarness | undefined;
let userId = IDENTITY.userId;
const authService = { subscribeAuth: () => () => {}, getAuthSession: () => ({ userId }) };
const releaseRoomLinksOutside = vi.fn(
  (scope: { roomCode: string | null; userId: string | null }) => {
    const current = link.getSnapshot().identity;
    if (current && (current.room.roomCode !== scope.roomCode || current.userId !== scope.userId))
      link.close();
  },
);
const loadGame = vi.fn((_game: string) => ({ roomScreen: Screen }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({ user: { id: userId }, loading: false }),
}));
vi.mock('@/contexts/ServiceContext', () => ({
  useServices: () => ({ authService, roomDirectory: { getRoom }, releaseRoomLinksOutside }),
}));
vi.mock('@/games/clientModules', () => ({ useClientGameModule: (game: string) => loadGame(game) }));

function Table({ room, entryReason }: GameRoomScreenProps) {
  useAutoShowRoomShareQr({ isHost: true, entryReason, openShare });
  return <p>{room.roomId}</p>;
}
function Screen(props: GameRoomScreenProps<'werewolf'>) {
  return (
    <RoomEntryBoundary room={props.room} session={harness?.link ?? link} onExit={vi.fn()}>
      {() => <Table {...props} />}
    </RoomEntryBoundary>
  );
}

function ManualEntry() {
  const navigate = useNavigate();
  return (
    <JoinRoomDialog open onClose={vi.fn()} onJoin={(code) => void navigate(`/room/${code}`)} />
  );
}
function mount(manual = false) {
  const router = createMemoryRouter([
    {
      Component: RoomLinkScope,
      children: [
        { path: '/', element: manual ? <ManualEntry /> : <p>home</p> },
        { path: '/settings/:roomCode', element: <p>settings</p> },
        {
          path: '/room/:roomCode',
          Component: RoomPage,
          handle: { page: { transition: 'none', title: false } },
        },
      ],
    },
  ]);
  stopRecording = recordPageTransitions(router);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  localStorage.clear();
  getRoom.mockReset().mockResolvedValue(a);
  openShare.mockClear();
  userId = IDENTITY.userId;
  loadGame.mockClear();
  link = makeLink();
});
let stopRecording: () => void;
afterEach(() => {
  harness = undefined;
  closeAllLinks();
  stopRecording();
  focusManager.setFocused(undefined);
});

it.each([
  { via: 'home', late: a },
  { via: 'home', late: b },
  { via: 'another code', late: a },
])(
  'isolates a new visit via $via from a pending refetch returning $late.roomId',
  async ({ via, late }) => {
    const router = mount(via === 'home');
    await act(() => router.navigate('/room/1234'));
    await screen.findByText(a.roomId);
    let finish!: (value: RoomRecord) => void;
    const pending = new Promise<RoomRecord>((resolve) => {
      finish = resolve;
    });
    getRoom.mockReturnValueOnce(pending);
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(getRoom).toHaveBeenCalledTimes(2));
    getRoom.mockResolvedValue(b);
    if (via === 'home') {
      await act(() => router.navigate('/'));
      expect(link.getSnapshot().phase).toBe('idle');
      const user = userEvent.setup();
      for (const digit of a.roomCode)
        await user.click(screen.getByTestId(TESTIDS.numpadKey(digit)));
      await user.click(screen.getByTestId(TESTIDS.joinRoomSubmitButton));
    } else {
      getRoom.mockResolvedValueOnce({ ...a, roomId: 'other', roomCode: '5678' });
      await act(() => router.navigate('/room/5678'));
      await screen.findByText('other');
      await act(() => router.navigate('/room/1234'));
    }
    await screen.findByText(b.roomId);
    expect(getRoom).toHaveBeenCalledTimes(via === 'home' ? 3 : 4);
    await act(async () => {
      finish(late);
      await pending;
    });
    expect(screen.getByText(b.roomId)).toBeInTheDocument();
    expect(link.connect.mock.calls.map(([identity]) => identity.room.roomId)).toEqual(
      via === 'home' ? [a.roomId, b.roomId] : [a.roomId, 'other', b.roomId],
    );
  },
);

it('does not transfer a creation prompt to another account', async () => {
  userId = 'other';
  const router = mount();
  await act(async () => replaceWithCreatedRoom(router.navigate, a));
  await screen.findByText(a.roomId);
  expect(openShare).not.toHaveBeenCalled();
});

async function startCreatedRoom() {
  const current = createLinkHarness();
  harness = current;
  const router = mount();
  await act(async () => replaceWithCreatedRoom(router.navigate, a));
  await waitFor(() => expect(router.state.location.state).toEqual({ roomId: a.roomId }));
  await waitFor(() => expect(current.sockets.sockets).toHaveLength(1));
  const first = current.sockets.latest();
  act(() => first.serverOpen());
  expect(current.link.getSnapshot()).toMatchObject({
    phase: 'entering',
    status: { kind: 'syncing' },
  });
  expect(openShare).not.toHaveBeenCalled();
  return { current, router, first };
}

async function finishSync(current: LinkHarness) {
  const socket = current.sockets.latest();
  const request = parseClientFrame(socket.sentFrames[0]);
  if (request.type !== 'SYNC') throw new Error('Missing SYNC');
  act(() =>
    socket.serverSend({
      type: 'SYNC_RESULT',
      requestId: request.requestId,
      outcome: 'snapshot',
      snapshot: snapshotAt(1),
    }),
  );
  await screen.findByText(a.roomId);
  expect(current.link.getSnapshot()).toMatchObject({
    phase: 'ready',
    status: { kind: 'live' },
    identity: IDENTITY,
  });
}
it.each(['before', 'after'])(
  'retains one creation share across directory failure %s first SYNC',
  async (when) => {
    const { current, router, first } = await startCreatedRoom();
    if (when === 'after') await finishSync(current);
    expect(openShare).toHaveBeenCalledTimes(when === 'after' ? 1 : 0);
    getRoom.mockRejectedValueOnce(new TypeError('network'));
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await screen.findByText('房间加载失败，请重试');
    expect(router.state.location.state).toEqual({ roomId: a.roomId });
    expect(first.closedWith?.code).toBe(when === 'before' ? 1000 : undefined);
    expect(current.link.getSnapshot().phase).toBe(when === 'before' ? 'idle' : 'ready');
    await userEvent.click(screen.getByText('重试'));
    if (when === 'before') {
      await waitFor(() => expect(current.sockets.sockets).toHaveLength(2));
      act(() => current.sockets.latest().serverOpen());
      expect(openShare).not.toHaveBeenCalled();
      await finishSync(current);
    } else {
      await screen.findByText(a.roomId);
      expect(current.sockets.sockets).toHaveLength(1);
      expect(current.link.getSnapshot().status.kind).toBe('live');
    }
    expect(getRoom).toHaveBeenCalledTimes(3);
    expect(router.state.location.state).toEqual({ roomId: a.roomId });
    expect(openShare).toHaveBeenCalledOnce();
  },
);

it.each(['before', 'after'])(
  'opens the creation QR once when admission fails %s first SYNC',
  async (when) => {
    const { current, router, first } = await startCreatedRoom();
    if (when === 'after') {
      await finishSync(current);
      expect(openShare).toHaveBeenCalledOnce();
      act(() => first.serverClose(1006));
      await waitFor(() => expect(current.sockets.sockets).toHaveLength(2));
      act(() => current.sockets.latest().serverOpen());
    }
    act(() =>
      current.sockets.latest().serverClose(REALTIME_CLOSE_CODE.AUTH_REJECTED, 'unauthorized'),
    );
    await userEvent.click(await screen.findByText('重试'));
    await waitFor(() => expect(current.sockets.sockets).toHaveLength(when === 'before' ? 2 : 3));
    act(() => current.sockets.latest().serverOpen());
    expect(openShare).toHaveBeenCalledTimes(when === 'before' ? 0 : 1);
    await finishSync(current);
    expect(router.state.location.state).toEqual({ roomId: a.roomId });
    expect(getRoom).toHaveBeenCalledOnce();
    expect(openShare).toHaveBeenCalledOnce();
  },
);

it.each(['created', 'admin'])('rejects a recycled code before entry from %s', async (source) => {
  getRoom.mockResolvedValue(source === 'admin' ? { ...b, gameType: 'avalon' } : b);
  const router = mount();
  await act(async () => {
    if (source === 'created') replaceWithCreatedRoom(router.navigate, a);
    else enterKnownRoom(router.navigate, a);
  });
  await screen.findByText('房间不存在');
  expect(loadGame).not.toHaveBeenCalled();
  expect(link.connect).not.toHaveBeenCalled();
  expect(getRecentRooms(IDENTITY.userId)).toEqual([]);
  expect(openShare).not.toHaveBeenCalled();
});

it.each(['ready', 'waiting', 'closed', 'subpage'])(
  'keeps the original identity after %s',
  async (phase) => {
    const router = mount();
    await act(async () => replaceWithCreatedRoom(router.navigate, a));
    await screen.findByText(a.roomId);
    await waitFor(() => expect(router.state.location.state).toEqual({ roomId: a.roomId }));
    expect(getRoom).toHaveBeenCalledOnce();
    expect(openShare).toHaveBeenCalledOnce();
    getRoom.mockResolvedValue(b);
    if (phase === 'subpage') {
      await act(() => router.navigate('/settings/1234'));
      await act(async () => returnToActiveRoom(router.navigate, a.roomCode));
    } else {
      if (phase === 'waiting')
        act(() =>
          link.publish(
            readyLinkSnapshot(IDENTITY, snapshotAt(1), {
              status: { kind: 'waiting', cause: 'backoff', attempt: 2, nextRetryAtMs: 5000 },
            }),
          ),
        );
      if (phase === 'closed')
        act(() =>
          link.publish({
            ...idleLinkSnapshot<TestState>(),
            phase: 'closed',
            identity: IDENTITY,
            status: { kind: 'closed', reason: 'roomDeleted' },
          }),
        );
      await act(async () => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
    }
    await screen.findByText('房间不存在');
    expect(link.getSnapshot().phase).toBe('idle');
    expect(link.dispatch).not.toHaveBeenCalled();
    expect(link.connect).toHaveBeenCalledOnce();
    expect(getRecentRooms(IDENTITY.userId).map((room) => room.roomId)).toEqual([a.roomId]);
    expect(openShare).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByText('返回首页'));
    await screen.findByText('home');
    await act(() => router.navigate('/room/1234'));
    await screen.findByText(b.roomId);
    expect(openShare).toHaveBeenCalledOnce();
  },
);

it('reuses the live room on return and retries the same instance without repeating the QR', async () => {
  const router = mount();
  await act(async () => replaceWithCreatedRoom(router.navigate, a));
  await screen.findByText(a.roomId);
  await act(() => router.navigate('/settings/1234'));
  await screen.findByText('settings');
  await act(async () => returnToActiveRoom(router.navigate, a.roomCode));
  await screen.findByText(a.roomId);
  expect(link.connect).toHaveBeenCalledOnce();
  act(() =>
    link.publish({
      ...idleLinkSnapshot<TestState>(),
      phase: 'closed',
      identity: IDENTITY,
      status: { kind: 'closed', reason: 'roomDeleted' },
    }),
  );
  await userEvent.click(await screen.findByText('重试'));
  await screen.findByText(a.roomId);
  expect(link.connect).toHaveBeenCalledTimes(2);
  expect(openShare).toHaveBeenCalledOnce();
  getRoom.mockResolvedValue({ ...b, roomCode: '5678' });
  await act(() => router.navigate('/room/5678'));
  await screen.findByText(b.roomId);
  expect(link.getSnapshot().identity?.room.roomCode).toBe('5678');
});

it('binds a code-only visit through a failed lookup and releases it on account change', async () => {
  const router = mount();
  await act(() => router.navigate('/room/1234'));
  await screen.findByText(a.roomId);
  getRoom.mockRejectedValueOnce(new TypeError('network')).mockResolvedValue(b);
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await userEvent.click(await screen.findByText('重试'));
  await screen.findByText('房间不存在');
  userId = 'other';
  await act(() => router.navigate('/room/1234'));
  await screen.findByText(b.roomId);
  expect(getRecentRooms(userId).map((room) => room.roomId)).toEqual([b.roomId]);
});

it('retains a code-only destination across an animated settings page and terminal close', async () => {
  const router = mount();
  await act(() => router.navigate('/room/1234'));
  await screen.findByText(a.roomId);
  await act(() => router.navigate('/settings/1234'));
  await screen.findByText('settings');
  link.publish({
    ...idleLinkSnapshot<TestState>(),
    phase: 'closed',
    identity: IDENTITY,
    status: { kind: 'closed', reason: 'roomDeleted' },
  });
  getRoom.mockResolvedValue(b);
  await act(async () => returnToActiveRoom(router.navigate, a.roomCode));
  await screen.findByText('房间不存在');
  expect(link.connect).toHaveBeenCalledOnce();
});
