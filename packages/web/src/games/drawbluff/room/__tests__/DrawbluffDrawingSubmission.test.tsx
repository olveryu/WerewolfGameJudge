/**
 * The drawbluff drawing submission through the real room session (`useReadyRoomSession`): reserve,
 * render and upload are one `submitSequence`, so the room's key group holds until the upload
 * settles, the drawing freezes meanwhile, and only the projection marks the drawing submitted.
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
import userEvent from '@testing-library/user-event';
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
import { showErrorToast, showNoticeToast } from '@/utils/alertPresets';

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

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: vi.fn() }));
vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showErrorToast: vi.fn(),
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
      effectiveSeat: HOST_SEAT,
      controlledSeat: null,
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
  }: {
    elements: readonly DrawingElement[];
    isEnabled: boolean;
    onElementComplete: (element: DrawingElement) => void;
  }) => (
    <button
      data-testid="test-drawing"
      aria-disabled={!isEnabled}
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

/** The host's view after the server accepted the reservation (the snapshot the upload reads). */
function reservedView(): DrawbluffView {
  const view = project(state);
  const match = view.match;
  if (match === null) throw new Error('drawing stage requires a match');
  return {
    ...view,
    match: {
      ...match,
      privatePictures: match.privatePictures.map((picture) =>
        picture.artistSeat === HOST_SEAT
          ? { ...picture, reservation: { submissionId: 'submission-1', entryId: 'entry-1' } }
          : picture,
      ),
    },
  };
}

/** The host's view after the server stored the drawing: the projection lists the seat. */
function submittedView(): DrawbluffView {
  const view = reservedView();
  const match = view.match;
  if (match === null) throw new Error('drawing stage requires a match');
  return { ...view, match: { ...match, submittedDrawingSeats: [HOST_SEAT] } };
}

function publish(view: DrawbluffView, revision: number): void {
  act(() => {
    link.publishRoom({ gameType: 'drawbluff', revision, state: view });
  });
}

function uploaded(view: DrawbluffView): RoomCommandResult<DrawbluffView> {
  return createRoomCommandResult({
    kind: 'committed',
    commandId: 'drawbluff-media-commit:submission-1',
    state: view,
    revision: 3,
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

function reserveAccepted(): (command: DrawbluffCommand) => Promise<DispatchOutcome<DrawbluffView>> {
  return async (command) => {
    if (command.type !== 'drawbluff.drawing.reserve') throw new Error(`unexpected ${command.type}`);
    const view = reservedView();
    link.publishRoom({ gameType: 'drawbluff', revision: 2, state: view });
    return successfulRoomCommand(view, 'reserve', 2);
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useAuthContext).mockReturnValue({ user } as ReturnType<typeof useAuthContext>);
  vi.spyOn(drawbluffRenderer, 'renderDrawing').mockResolvedValue(
    new Blob(['png'], { type: 'image/png' }),
  );
  state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'drawing',
  );
  link = createFakeRoomLink<DrawbluffView, DrawbluffCommand>(
    readyLinkSnapshot(testIdentity('drawbluff'), {
      gameType: 'drawbluff',
      revision: 1,
      state: project(state),
    }),
  );
  roomCommands = null;
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('freezes the drawing until the upload settles and says 已完成 only once the projection lists the seat', async () => {
  const userActions = userEvent.setup();
  let finishUpload!: (result: RoomCommandResult<DrawbluffView>) => void;
  const uploadDrawing = vi.fn(
    () =>
      new Promise<RoomCommandResult<DrawbluffView>>((resolve) => {
        finishUpload = resolve;
      }),
  );
  link.dispatch.mockImplementation(reserveAccepted());
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });

  await userActions.click(screen.getByTestId('test-drawing'));
  await userActions.click(screen.getByRole('button', { name: '完成作画' }));
  await waitFor(() => expect(uploadDrawing).toHaveBeenCalledTimes(1));

  // Reserved, rendered, uploading: the room is held by the whole submission.
  expect(uploadDrawing).toHaveBeenCalledWith('1234', 'submission-1', expect.any(Blob), null);
  expect(screen.getByTestId('test-drawing')).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByRole('button', { name: '撤销' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '完成作画' })).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByText('已完成，等待其他玩家。')).not.toBeInTheDocument();

  await act(async () => {
    finishUpload(uploaded(submittedView()));
  });
  expect(roomCommands?.holds('any')).toBe(false);
  // The upload result is not applied to the session: the projection still lacks the seat.
  expect(screen.queryByText('已完成，等待其他玩家。')).not.toBeInTheDocument();

  publish(submittedView(), 3);
  expect(screen.getByText('已完成，等待其他玩家。')).toBeInTheDocument();
  expect(showErrorToast).not.toHaveBeenCalled();
});

it('returns to the same drawing after a rejected upload, shown once, and can submit again', async () => {
  const userActions = userEvent.setup();
  const uploadDrawing = vi.fn(async () =>
    createRoomCommandResult<DrawbluffView>({
      kind: 'rejected',
      commandId: 'drawbluff-media-commit:submission-1',
      reason: 'drawbluff_reservation_invalid',
    }),
  );
  link.dispatch.mockImplementation(reserveAccepted());
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });

  await userActions.click(screen.getByTestId('test-drawing'));
  await userActions.click(screen.getByTestId('test-drawing'));
  await userActions.click(screen.getByRole('button', { name: '完成作画' }));

  await waitFor(() => expect(showErrorToast).toHaveBeenCalledTimes(1));
  expect(showErrorToast).toHaveBeenCalledWith('提交画作失败', '提交画作失败，请重试');
  expect(screen.getByTestId('test-drawing')).toHaveAttribute('aria-disabled', 'false');
  expect(screen.getByTestId('test-drawing')).toHaveTextContent('2');
  expect(screen.getByRole('button', { name: '撤销' })).toBeEnabled();
  expect(screen.queryByText('已完成，等待其他玩家。')).not.toBeInTheDocument();

  uploadDrawing.mockResolvedValueOnce(uploaded(submittedView()));
  await userActions.click(screen.getByRole('button', { name: '完成作画' }));
  await waitFor(() => expect(uploadDrawing).toHaveBeenCalledTimes(2));
  expect(showErrorToast).toHaveBeenCalledTimes(1);
});

it('neither renders nor uploads when the reservation is rejected, and presents it once by its label', async () => {
  const userActions = userEvent.setup();
  const uploadDrawing = vi.fn();
  link.dispatch.mockImplementation(async () => rejectedRoomCommand('drawbluff_phase_invalid'));
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });

  await userActions.click(screen.getByTestId('test-drawing'));
  await userActions.click(screen.getByRole('button', { name: '完成作画' }));

  await waitFor(() => expect(showNoticeToast).toHaveBeenCalledTimes(1));
  expect(showNoticeToast).toHaveBeenCalledWith('预留画作失败', '测试失败文案');
  expect(link.dispatch).toHaveBeenCalledWith(
    { type: 'drawbluff.drawing.reserve', gameSequence: state.gameSequence, round: 1 },
    { controlledSeat: null, label: '预留画作', durable: false },
  );
  expect(drawbluffRenderer.renderDrawing).not.toHaveBeenCalled();
  expect(uploadDrawing).not.toHaveBeenCalled();
  expect(showErrorToast).not.toHaveBeenCalled();
  expect(screen.getByTestId('test-drawing')).toHaveAttribute('aria-disabled', 'false');
  expect(screen.getByTestId('test-drawing')).toHaveTextContent('1');
});
