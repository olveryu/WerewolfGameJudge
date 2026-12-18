/**
 * Drawbluff drawing through the real room session (`useReadyRoomSession`): drawing is untimed and
 * 「完成编辑 / 继续编辑」 only marks the seat, keeping the canvas on the device; every artist done
 * arms the shared 5 s settle countdown, shown beside the key; once it closes drawing (the
 * `collecting` stage) the device uploads the drawing it holds — reserve, render and upload as one
 * `submitSequence` — and offers a retry when that fails.
 */
import {
  type DrawbluffCommand,
  type DrawbluffState,
  type DrawbluffView,
  getDrawbluffViewModel,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';
import type { RoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import { createRoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

import { type KeyGroup, KeyGroupProvider } from '@/components/keyGroup';
import type { User } from '@/contexts/AuthContext';
import { useAuthContext } from '@/contexts/AuthContext';
import type { DrawingElement } from '@/features/drawing/model/drawing';
import type { DrawingMediaTransport } from '@/features/drawing/services/createDrawingMediaTransport';
import { useReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import { drawbluffRenderer } from '@/games/drawbluff/services/drawbluffMedia';
import type { DispatchOutcome } from '@/platform/realtime/types';
import {
  buildDrawbluffTestLobby,
  playDrawbluffTestGameToStage,
  startDrawbluffTestGame,
} from '@/test-utils/drawbluffState';
import {
  createFakeRoomLink,
  type FakeRoomLink,
  readyLinkSnapshot,
  testIdentity,
} from '@/test-utils/linkSnapshot';
import { rejectedRoomCommand, successfulRoomCommand } from '@/test-utils/roomCommand';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';
import { TESTIDS } from '@/testids';
import { showDismissAlert, showErrorToast, showNoticeToast } from '@/utils/alertPresets';

import { drawbluffReview } from '../../review/drawbluffReview';
import { DrawbluffRoomScreen } from '../DrawbluffRoomScreen';

const HOST_SEAT = 0;
const user: User = {
  id: 'host',
  email: null,
  displayName: '房主',
  avatarUrl: null,
  customAvatarUrl: null,
  avatarFrame: null,
  seatFlair: null,
  nameStyle: null,
  equippedEffect: null,
  seatAnimation: null,
  isAnonymous: true,
};

let state: DrawbluffState;
let link: FakeRoomLink<DrawbluffView, DrawbluffCommand>;
/** The room group the screen's hook built this render; the shell mock provides it to the keys. */
let roomCommands: KeyGroup | null = null;
/** The bot seat the host has taken over; read when the screen next renders. */
let controlledSeat: number | null = null;

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: vi.fn() }));
vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showErrorToast: vi.fn(),
  showDismissAlert: vi.fn(),
  showNoticeToast: vi.fn(),
}));
vi.mock('@/features/room/components/RoomEntryBoundary', () => ({
  RoomEntryBoundary: ({ children }: { children: (entry: null) => ReactNode }) => children(null),
}));
vi.mock('@/features/room/components/RoomShell', () => ({
  RoomShell: ({ content }: { content: { beforeSeatBoard?: ReactNode; element?: ReactNode } }) => {
    if (roomCommands === null) throw new Error('room group not built before the shell rendered');
    return (
      <KeyGroupProvider group={roomCommands}>
        {content.beforeSeatBoard}
        {content.element}
      </KeyGroupProvider>
    );
  },
}));
vi.mock('../hooks/useDrawbluffRoomState', () => ({
  useDrawbluffRoomState: () => {
    const ready = useReadyRoomSession(link, () => '测试失败文案');
    roomCommands = ready.commands;
    return {
      state: ready.state,
      viewModel: getDrawbluffViewModel(state, HOST_SEAT),
      // The ranking reads avatars from the seat board: every seat of the four-seat lobby is taken.
      shellModel: {
        seats: { source: seatSource([0, 1, 2, 3].map((seat) => seatViewModel(seat))) },
      },
      reviewOverlay: null,
      roleViewing: {
        isOpen: false,
        entrance: 'review',
        acknowledgeKey: { onClick: vi.fn() },
        open: vi.fn(),
      },
      remainingSeconds: null,
      isOverdue: false,
      isHost: true,
      mySeat: HOST_SEAT,
      effectiveSeat: controlledSeat ?? HOST_SEAT,
      controlledSeat,
      roomCode: '1234',
      session: link,
      commands: ready.commands,
      submit: ready.submit,
      submitSequence: ready.submitSequence,
    };
  },
}));
vi.mock('@/features/drawing/components/DrawingCanvas', () => ({
  DrawingCanvas: ({
    elements,
    isEnabled,
    onElementComplete,
    onElementChange,
  }: {
    elements: readonly DrawingElement[];
    isEnabled: boolean;
    onElementComplete: (element: DrawingElement) => void;
    onElementChange: (element: DrawingElement) => void;
  }) => (
    <button
      data-testid="test-drawing"
      aria-disabled={!isEnabled}
      onPointerDown={() =>
        onElementChange({
          id: `stroke-${elements.length}`,
          kind: 'brush',
          color: '#171717',
          width: 5,
          points: [{ x: 0, y: 0 }],
        })
      }
      onClick={() =>
        onElementComplete({
          id: `stroke-${elements.length}`,
          kind: 'brush',
          color: '#171717',
          width: 5,
          points: [{ x: 0, y: 0 }],
        })
      }
    >
      {elements.length}
    </button>
  ),
}));

function project(next: DrawbluffState): DrawbluffView {
  return projectDrawbluffStateForUser(next, user.id);
}

function withMatch(
  view: DrawbluffView,
  edit: (match: NonNullable<DrawbluffView['match']>) => NonNullable<DrawbluffView['match']>,
): DrawbluffView {
  if (view.match === null) throw new Error('playing stage requires a match');
  return { ...view, match: edit(view.match) };
}

/** The drawing view with these artists marked done (and, when all are, the armed countdown). */
function readyView(readySeats: readonly number[], deadlineAt: number | null = null) {
  return withMatch(project(drawing), (match) => ({
    ...match,
    readyDrawingSeats: readySeats,
    deadlineAt,
  }));
}

/** Seats whose reservation the fake server accepted this collection. */
let reservedSeats: Set<number>;

/** The host's collecting view with the accepted reservations (`submission-<seat + 1>`). */
function reservedView(): DrawbluffView {
  return withMatch(project(collecting), (match) => ({
    ...match,
    privatePictures: match.privatePictures.map((picture) =>
      reservedSeats.has(picture.artistSeat)
        ? {
            ...picture,
            reservation: {
              submissionId: `submission-${picture.artistSeat + 1}`,
              entryId: `entry-${picture.artistSeat + 1}`,
            },
          }
        : picture,
    ),
  }));
}

function publish(view: DrawbluffView, revision: number): void {
  act(() => {
    link.publishRoom({ gameType: 'drawbluff', revision, state: view });
  });
}

function uploaded(): RoomCommandResult<DrawbluffView> {
  return createRoomCommandResult({
    kind: 'committed',
    commandId: 'drawbluff-media-commit:submission-1',
    state: reservedView(),
    revision: 9,
    outcome: { kind: 'success' },
  });
}

function renderRoom(media: DrawingMediaTransport<DrawbluffView>) {
  return render(
    <MemoryRouter>
      <DrawbluffRoomScreen
        room={{
          roomCode: '1234',
          roomId: 'room-1234',
          gameType: 'drawbluff',
          hostUserId: 'host',
          createdAt: new Date(0),
        }}
        entryReason={null}
        onOpenMusicSettings={() => {}}
        onOpenRoomSettings={() => {}}
        onOpenUserSettings={() => {}}
        session={link}
        review={drawbluffReview}
        media={media}
      />
    </MemoryRouter>,
  );
}

/** The server: marks land on the drawing view, a reservation on the collecting view. */
function server(): (
  command: DrawbluffCommand,
  options: { readonly controlledSeat: number | null },
) => Promise<DispatchOutcome<DrawbluffView>> {
  return async (command, options) => {
    if (command.type === 'drawbluff.drawing.ready.set') {
      const view = readyView(command.isReady ? [HOST_SEAT] : []);
      link.publishRoom({ gameType: 'drawbluff', revision: 2, state: view });
      return successfulRoomCommand(view, 'ready', 2);
    }
    if (command.type !== 'drawbluff.drawing.reserve') throw new Error(`unexpected ${command.type}`);
    reservedSeats.add(options.controlledSeat ?? HOST_SEAT);
    const view = reservedView();
    link.publishRoom({ gameType: 'drawbluff', revision: 9, state: view });
    return successfulRoomCommand(view, 'reserve', 9);
  };
}

let drawing: DrawbluffState;
let collecting: DrawbluffState;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useAuthContext).mockReturnValue({ user } as ReturnType<typeof useAuthContext>);
  vi.spyOn(drawbluffRenderer, 'hasVisibleInk').mockImplementation(
    (elements) => elements.length > 0,
  );
  vi.spyOn(drawbluffRenderer, 'renderDrawing').mockResolvedValue(
    new Blob(['png'], { type: 'image/png' }),
  );
  const started = startDrawbluffTestGame(buildDrawbluffTestLobby());
  drawing = playDrawbluffTestGameToStage(started, 'drawing');
  collecting = playDrawbluffTestGameToStage(started, 'collecting');
  state = drawing;
  link = createFakeRoomLink<DrawbluffView, DrawbluffCommand>(
    readyLinkSnapshot(testIdentity('drawbluff'), {
      gameType: 'drawbluff',
      revision: 1,
      state: project(drawing),
    }),
  );
  roomCommands = null;
  controlledSeat = null;
  reservedSeats = new Set();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** The host takes a bot's seat over, draws one stroke for it and gives the seat back. */
async function drawForBot(userActions: UserEvent, seat: number): Promise<void> {
  controlledSeat = seat;
  publish(readyView([]), 2 * seat);
  expect(screen.getByTestId('test-drawing')).toHaveTextContent('0');
  await userActions.click(screen.getByTestId('test-drawing'));
  controlledSeat = null;
  publish(readyView([]), 2 * seat + 1);
}

it('blocks untouched, undone and visually blank drawings before marking them done', async () => {
  const userActions = userEvent.setup();
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing: vi.fn() });
  const done = screen.getByRole('button', { name: '完成编辑' });
  expect(done).toBeDisabled();
  await userActions.click(screen.getByTestId('test-drawing'));
  expect(done).toBeEnabled();
  await userActions.click(screen.getByRole('button', { name: '撤销' }));
  expect(done).toBeDisabled();
  await userActions.click(screen.getByTestId('test-drawing'));
  vi.mocked(drawbluffRenderer.hasVisibleInk).mockReturnValue(false);
  await userActions.click(done);
  expect(showDismissAlert).toHaveBeenCalledOnce();
  expect(link.dispatch).not.toHaveBeenCalled();
});

it('hands in a still-held second stroke when the countdown closes drawing', async () => {
  const userActions = userEvent.setup();
  const uploadDrawing = vi.fn(async () => uploaded());
  link.dispatch.mockImplementation(server());
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });
  const canvas = screen.getByTestId('test-drawing');
  await userActions.click(canvas);
  await userActions.pointer({ target: canvas, keys: '[TouchA>]' });
  publish(project(collecting), 8);
  await waitFor(() => expect(uploadDrawing).toHaveBeenCalledOnce());
  const [elements] = vi.mocked(drawbluffRenderer.renderDrawing).mock.calls[0]!;
  expect(elements.map((element) => element.id)).toEqual(['stroke-0', 'stroke-1']);
});

it('marks the drawing done without uploading, locks the canvas and lets 继续编辑 unlock it', async () => {
  const userActions = userEvent.setup();
  const uploadDrawing = vi.fn();
  link.dispatch.mockImplementation(server());
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });

  // Nothing to hand in yet: an empty canvas cannot be marked done.
  expect(screen.getByRole('button', { name: '完成编辑' })).toBeDisabled();
  await userActions.click(screen.getByTestId('test-drawing'));
  await userActions.click(screen.getByRole('button', { name: '完成编辑' }));
  expect(link.dispatch).toHaveBeenCalledWith(
    {
      type: 'drawbluff.drawing.ready.set',
      gameSequence: drawing.gameSequence,
      round: 1,
      isReady: true,
    },
    expect.objectContaining({ controlledSeat: null, label: '完成编辑' }),
  );
  await screen.findByRole('button', { name: '继续编辑' });
  expect(screen.getByTestId('test-drawing')).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByTestId(TESTIDS.drawbluffDrawingReadyStatus)).toHaveTextContent(
    '画好了，等其他人画完',
  );
  // The drawing stays on this device: nothing is reserved, rendered or uploaded.
  expect(drawbluffRenderer.renderDrawing).not.toHaveBeenCalled();
  expect(uploadDrawing).not.toHaveBeenCalled();

  await userActions.click(screen.getByRole('button', { name: '继续编辑' }));
  await screen.findByRole('button', { name: '完成编辑' });
  expect(screen.getByTestId('test-drawing')).toHaveAttribute('aria-disabled', 'false');
  expect(screen.getByTestId('test-drawing')).toHaveTextContent('1');
});

it('shows the shared countdown beside 继续编辑 once every artist is done', async () => {
  link.dispatch.mockImplementation(server());
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing: vi.fn() });
  publish(readyView([0, 1, 2, 3], Date.now() + 3000), 5);
  expect(screen.getByTestId(TESTIDS.roomReadySettleCountdown)).toHaveTextContent(
    /已全部完成，\d 秒后交稿/,
  );
  // Changes stay open during the countdown: 继续编辑 cancels it.
  expect(screen.getByRole('button', { name: '继续编辑' })).toBeEnabled();
});

it('uploads the drawing it holds once the countdown closes drawing', async () => {
  const userActions = userEvent.setup();
  const uploadDrawing = vi.fn(async () => uploaded());
  link.dispatch.mockImplementation(server());
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });
  await userActions.click(screen.getByTestId('test-drawing'));
  await userActions.click(screen.getByTestId('test-drawing'));
  await drawForBot(userActions, 2);
  await drawForBot(userActions, 3);

  publish(project(collecting), 8);
  await waitFor(() => expect(uploadDrawing).toHaveBeenCalled());
  expect(link.dispatch).toHaveBeenCalledWith(
    { type: 'drawbluff.drawing.reserve', gameSequence: collecting.gameSequence, round: 1 },
    expect.objectContaining({ controlledSeat: null, label: '预留画作' }),
  );
  // The device hands in the very drawing it kept: both strokes.
  expect(vi.mocked(drawbluffRenderer.renderDrawing).mock.calls[0]?.[0]).toHaveLength(2);
  expect(uploadDrawing).toHaveBeenCalledWith('1234', 'submission-1', expect.any(Blob), null);
  // The host also hands in the bot seats it drew for, each under its own seat.
  await waitFor(() => expect(uploadDrawing).toHaveBeenCalledTimes(3));
  expect(uploadDrawing).toHaveBeenCalledWith('1234', 'submission-3', expect.any(Blob), 2);
  expect(uploadDrawing).toHaveBeenCalledWith('1234', 'submission-4', expect.any(Blob), 3);
  expect(screen.getByText('交画中')).toBeInTheDocument();
  await waitFor(() => expect(roomCommands?.holds('any')).toBe(false));
  expect(showErrorToast).not.toHaveBeenCalled();
});

it('offers a retry after a rejected upload, shown once, and uploads again', async () => {
  const userActions = userEvent.setup();
  const uploadDrawing = vi.fn(async () =>
    createRoomCommandResult<DrawbluffView>({
      kind: 'rejected',
      commandId: 'drawbluff-media-commit:submission-1',
      reason: 'drawbluff_reservation_invalid',
    }),
  );
  link.dispatch.mockImplementation(server());
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });
  await userActions.click(screen.getByTestId('test-drawing'));
  await drawForBot(userActions, 2);
  await drawForBot(userActions, 3);
  publish(project(collecting), 8);

  await screen.findByText('画作上传失败');
  expect(showErrorToast).toHaveBeenCalledTimes(1);
  expect(showErrorToast).toHaveBeenCalledWith('交画失败', '交画失败，请重试');

  uploadDrawing.mockImplementation(async () => uploaded());
  await userActions.click(screen.getByTestId(TESTIDS.drawbluffCollectRetry));
  // The retry runs every seat still missing: the host's own and its two bots'.
  await waitFor(() => expect(uploadDrawing).toHaveBeenCalledTimes(4));
  await screen.findByText('交画中');
  expect(showErrorToast).toHaveBeenCalledTimes(1);
});

it('asks for a drawing lost to a reload again instead of handing in a blank one', async () => {
  const userActions = userEvent.setup();
  const uploadDrawing = vi.fn(async () => uploaded());
  link.dispatch.mockImplementation(server());
  // A page opened during the collection holds no drawing at all.
  link.publishRoom({ gameType: 'drawbluff', revision: 8, state: project(collecting) });
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });

  const canvas = await screen.findByTestId('test-drawing');
  expect(link.dispatch).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '完成编辑' })).toBeDisabled();
  await userActions.click(canvas);
  await userActions.click(screen.getByRole('button', { name: '完成编辑' }));
  await waitFor(() =>
    expect(uploadDrawing).toHaveBeenCalledWith('1234', 'submission-1', expect.any(Blob), null),
  );
  expect(vi.mocked(drawbluffRenderer.renderDrawing).mock.calls[0]?.[0]).toHaveLength(1);

  // Its own drawing in, the host is told which bots still need one.
  publish(
    withMatch(reservedView(), (match) => ({
      ...match,
      privatePictures: match.privatePictures.map((picture) =>
        picture.artistSeat === HOST_SEAT ? { ...picture, entryId: 'entry-1' } : picture,
      ),
    })),
    10,
  );
  expect(await screen.findByText('机器人的画没有保存下来')).toBeInTheDocument();
  expect(uploadDrawing).toHaveBeenCalledTimes(1);
});

it('neither renders nor uploads when the reservation is rejected, and presents it once by its label', async () => {
  const uploadDrawing = vi.fn();
  link.dispatch.mockImplementation(async () => rejectedRoomCommand('drawbluff_phase_invalid'));
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });
  await userEvent.click(screen.getByTestId('test-drawing'));
  publish(project(collecting), 8);

  await waitFor(() => expect(showNoticeToast).toHaveBeenCalledTimes(1));
  expect(showNoticeToast).toHaveBeenCalledWith('预留画作失败', '测试失败文案');
  expect(drawbluffRenderer.renderDrawing).not.toHaveBeenCalled();
  expect(uploadDrawing).not.toHaveBeenCalled();
  expect(showErrorToast).not.toHaveBeenCalled();
  await screen.findByText('画作上传失败');
});
