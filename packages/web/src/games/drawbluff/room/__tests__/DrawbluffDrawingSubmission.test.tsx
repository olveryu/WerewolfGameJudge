/**
 * The drawbluff drawing submission through the real room session (`useReadyRoomSession`): reserve,
 * render and upload are one `submitSequence`, so the room's key group holds until the upload
 * settles, the drawing freezes meanwhile, and only the projection marks the drawing submitted.
 */
import {
  type DrawbluffCommand,
  type DrawbluffState,
  type DrawbluffView,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';
import type { RoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import { createRoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

import { type KeyGroup, KeyGroupProvider } from '@/components/keyGroup';
import type { User } from '@/contexts/AuthContext';
import { useAuthContext } from '@/contexts/AuthContext';
import type { DrawingElement } from '@/features/drawing/model/drawing';
import type { DrawingMediaTransport } from '@/features/drawing/services/createDrawingMediaTransport';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import { drawbluffRenderer } from '@/games/drawbluff/services/drawbluffMedia';
import { apiClient } from '@/platform/http/client';
import type { DispatchOutcome } from '@/platform/realtime/types';
import { storage } from '@/platform/storage/localStorage';
import {
  buildDrawbluffTestLobby,
  driveDrawbluffTestCommand,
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

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: vi.fn() }));
vi.mock('@/features/gacha/queries/useGachaQuery', () => ({
  useGachaStatusQuery: () => ({ data: undefined }),
}));
vi.mock('@/platform/diagnostics/roomEvents', () => ({ recordRoomEvent: vi.fn() }));
vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showErrorToast: vi.fn(),
  showDismissAlert: vi.fn(),
  showNoticeToast: vi.fn(),
}));
vi.mock('@/features/room/components/RoomEntryBoundary', () => ({
  RoomEntryBoundary: ({
    children,
  }: {
    children: (entry: { connection: RoomShellModel['connection'] }) => ReactNode;
  }) =>
    children({
      connection: { status: { kind: 'live' }, pendingDurableCount: 0, onRetryNow: vi.fn() },
    }),
}));
vi.mock('@/features/room/components/RoomShell', () => ({
  RoomShell: ({
    model,
    content,
  }: {
    model: RoomShellModel;
    content: { beforeSeatBoard?: ReactNode; element?: ReactNode };
  }) => {
    roomCommands = model.commands;
    return (
      <KeyGroupProvider group={roomCommands}>
        <output data-testid="outstanding">
          {model.interactionTasks?.filter((task) => task.ready).length}
        </output>
        {content.beforeSeatBoard}
        {content.element}
      </KeyGroupProvider>
    );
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

/** The host's view after the server accepted the reservation (the snapshot the upload reads). */
function reservedView(submissionId = 'submission-1'): DrawbluffView {
  const view = project(state);
  const match = view.match;
  if (match === null) throw new Error('drawing stage requires a match');
  return {
    ...view,
    match: {
      ...match,
      privatePictures: match.privatePictures.map((picture) =>
        picture.artistSeat === HOST_SEAT
          ? { ...picture, reservation: { submissionId, entryId: `entry-${submissionId}` } }
          : picture,
      ),
    },
  };
}

/** The host's view after the server stored the drawing: the projection lists the seat. */
function submittedView(submissionId = 'submission-1', confirmedId = 'submission-1'): DrawbluffView {
  const view = reservedView(submissionId);
  const match = view.match;
  if (match === null) throw new Error('drawing stage requires a match');
  return {
    ...view,
    match: {
      ...match,
      submittedDrawingSeats: [HOST_SEAT],
      privatePictures: match.privatePictures.map((picture) =>
        picture.artistSeat === HOST_SEAT
          ? { ...picture, entryId: `entry-${confirmedId}` }
          : picture,
      ),
    },
  };
}

function publish(view: DrawbluffView, revision: number): void {
  act(() => {
    link.publishRoom({ gameType: 'drawbluff', revision, state: view });
  });
}

function uploaded(
  view: DrawbluffView,
  submissionId = 'submission-1',
  revision = 3,
): RoomCommandResult<DrawbluffView> {
  return createRoomCommandResult({
    kind: 'committed',
    commandId: `drawbluff-media-commit:${submissionId}`,
    state: view,
    revision,
    outcome: { kind: 'success' },
  });
}

function renderRoom(media: DrawingMediaTransport<DrawbluffView>) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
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
      </MemoryRouter>
    </QueryClientProvider>,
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

function lockDrawing() {
  if (!state.match) throw new Error('Missing drawing task');
  state = {
    ...state,
    match: { ...state.match, collecting: true, readySeats: [], deadlineAt: null },
  };
  publish(project(state), 2);
}

beforeEach(() => {
  for (const key of storage.keys('stage-work:')) storage.remove(key);
  vi.clearAllMocks();
  vi.spyOn(Date, 'now').mockReturnValue(1000);
  vi.spyOn(apiClient, 'json').mockResolvedValue({ success: true });
  vi.mocked(useAuthContext).mockReturnValue({ user } as ReturnType<typeof useAuthContext>);
  vi.spyOn(drawbluffRenderer, 'hasVisibleInk').mockReturnValue(true);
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

it('blocks untouched, undone and visually blank drawings before reserving', async () => {
  const userActions = userEvent.setup();
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing: vi.fn() });
  const submit = screen.getByRole('button', { name: '完成编辑' });
  expect(submit).toBeDisabled();
  await userActions.click(screen.getByTestId('test-drawing'));
  expect(submit).toBeEnabled();
  await userActions.click(screen.getByRole('button', { name: '撤销' }));
  expect(submit).toBeDisabled();
  await userActions.click(screen.getByTestId('test-drawing'));
  vi.mocked(drawbluffRenderer.hasVisibleInk).mockReturnValue(false);
  await userActions.click(submit);
  expect(showDismissAlert).toHaveBeenCalledOnce();
  expect(link.dispatch).not.toHaveBeenCalled();
  expect(drawbluffRenderer.renderDrawing).not.toHaveBeenCalled();
});

it('includes a still-held second stroke in the same snapshot checked and exported', async () => {
  const userActions = userEvent.setup();
  link.dispatch.mockImplementation(reserveAccepted());
  const uploadDrawing = vi.fn().mockResolvedValue(uploaded(submittedView()));
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });
  const canvas = screen.getByTestId('test-drawing');
  await userActions.click(canvas);
  await userActions.pointer({ target: canvas, keys: '[TouchA>]' });
  lockDrawing();
  await waitFor(() => expect(uploadDrawing).toHaveBeenCalledOnce());
  const [elements] = vi.mocked(drawbluffRenderer.renderDrawing).mock.calls[0]!;
  expect(elements.map((element) => element.id)).toEqual(['stroke-0', 'stroke-1']);
  expect(vi.mocked(drawbluffRenderer.hasVisibleInk).mock.calls[0]![0]).toBe(elements);
});

it('freezes the drawing and counts only the projected receipt', async () => {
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
  lockDrawing();
  await waitFor(() => expect(uploadDrawing).toHaveBeenCalledTimes(1));

  // Reserved, rendered, uploading: the room is held by the whole submission.
  expect(drawbluffRenderer.renderDrawing).toHaveBeenCalledWith([
    expect.objectContaining({ id: 'stroke-0' }),
  ]);
  expect(uploadDrawing).toHaveBeenCalledWith('1234', 'submission-1', expect.any(Blob), null);
  expect(screen.queryByTestId('test-drawing')).toBeNull();
  expect(screen.getByText('正在收稿 0/4')).toBeVisible();
  expect(screen.queryByText('画好了')).not.toBeInTheDocument();

  await act(async () => {
    finishUpload(uploaded(submittedView()));
  });
  expect(roomCommands?.holds('any')).toBe(false);
  // The upload result is not applied to the session: the projection still lacks the seat.
  expect(screen.queryByText('画好了')).not.toBeInTheDocument();

  publish(submittedView(), 3);
  expect(screen.getByText('正在收稿 1/4')).toBeVisible();
  expect(screen.queryByRole('button', { name: '继续编辑' })).toBeNull();
  expect(link.dispatch).toHaveBeenCalledTimes(1);
  expect(uploadDrawing).toHaveBeenCalledTimes(1);
  expect(showErrorToast).not.toHaveBeenCalled();
});

it('reports only readiness, withdraws it to edit and does not upload until lock', async () => {
  const actions = userEvent.setup();
  const uploadDrawing = vi.fn().mockResolvedValue(uploaded(submittedView()));
  let revision = 1;
  link.dispatch.mockImplementation(async (command) => {
    state = driveDrawbluffTestCommand(state, command);
    const view = project(state);
    link.publishRoom({ gameType: 'drawbluff', revision: ++revision, state: view });
    return successfulRoomCommand(view, `ready-${revision}`, revision);
  });
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });
  const finish = async () => {
    await actions.click(screen.getByTestId('test-drawing'));
    await actions.click(screen.getByRole('button', { name: '完成编辑' }));
    await waitFor(() => expect(roomCommands?.holds('any')).toBe(false));
  };
  expect(screen.getByTestId('outstanding')).toHaveTextContent('1');
  await finish();
  expect(screen.getByText('画好了')).toBeInTheDocument();
  await actions.click(screen.getByRole('button', { name: '继续编辑' }));
  expect(screen.getByTestId('test-drawing')).toHaveTextContent('1');
  await finish();
  expect(link.dispatch.mock.calls.map(([command]) => command)).toEqual(
    [true, false, true].map((ready) => ({
      type: 'drawbluff.task.ready',
      stage: 'drawing',
      round: 1,
      pictureIndex: 0,
      gameSequence: 1,
      ready,
    })),
  );
  expect(uploadDrawing).not.toHaveBeenCalled();
  const ids = link.dispatch.mock.calls.map(([, options]) => options.taskId);
  expect(ids[0]).toBeTruthy();
  expect(ids).toEqual([ids[0], ids[0], ids[0]]);
});

it.each(['writing', 'voting'] as const)(
  'keeps a guesser’s changed %s submission bound to the original task',
  async (stage) => {
    const actions = userEvent.setup();
    const guesser = { ...user, id: 'u1' };
    vi.mocked(useAuthContext).mockReturnValue({ user: guesser } as ReturnType<
      typeof useAuthContext
    >);
    state = playDrawbluffTestGameToStage(startDrawbluffTestGame(buildDrawbluffTestLobby()), stage);
    const view = () => projectDrawbluffStateForUser(state, guesser.id);
    link = createFakeRoomLink<DrawbluffView, DrawbluffCommand>(
      readyLinkSnapshot(testIdentity('drawbluff', { userId: guesser.id }), {
        gameType: 'drawbluff',
        revision: 2,
        state: view(),
      }),
    );
    let revision = 2;
    link.dispatch.mockImplementation(async (command) => {
      state = driveDrawbluffTestCommand(state, command, guesser.id);
      revision += 1;
      link.publishRoom({ gameType: 'drawbluff', revision, state: view() });
      return successfulRoomCommand(view(), `command-${revision}`, revision);
    });
    renderRoom({
      readDrawingDataUri: vi.fn().mockResolvedValue('data:image/png;base64,AA=='),
      uploadDrawing: vi.fn(),
    });
    for (const change of [false, true]) {
      if (stage === 'writing') {
        if (change) await actions.click(screen.getByRole('button', { name: '继续编辑' }));
        const field = screen.getByRole('textbox');
        await actions.clear(field);
        await actions.type(field, change ? '修改后' : '首次');
        await actions.click(screen.getByRole('button', { name: '完成编辑' }));
      } else {
        await actions.click(screen.getByRole('button', { name: change ? '假答案3' : '假答案2' }));
        await actions.click(screen.getByRole('button', { name: change ? '确认改票' : '确认选择' }));
      }
      await waitFor(() => expect(roomCommands?.holds('any')).toBe(false));
      expect(screen.getByTestId('outstanding')).toHaveTextContent('0');
    }
    const ids = link.dispatch.mock.calls.map(([, options]) => options.taskId);
    expect(ids[0]).toBeTruthy();
    expect(ids).toEqual(stage === 'writing' ? [ids[0], ids[0], ids[0]] : [ids[0], ids[0]]);
    expect(
      screen.getByText(stage === 'writing' ? /已准备：修改后/ : /已投：假答案3/),
    ).toBeInTheDocument();
  },
);

it('does not borrow a replacement reservation when the older command receipt arrives last', async () => {
  const uploadDrawing = vi.fn();
  link.dispatch.mockImplementationOnce(async () => {
    link.publishRoom({ gameType: 'drawbluff', revision: 3, state: reservedView('newer') });
    return successfulRoomCommand(reservedView(), 'old', 2);
  });
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });
  await userEvent.click(screen.getByTestId('test-drawing'));
  lockDrawing();
  await waitFor(() => expect(link.dispatch).toHaveBeenCalledOnce());
  expect(link.dispatch).toHaveBeenCalledOnce();
  expect(drawbluffRenderer.renderDrawing).not.toHaveBeenCalled();
  expect(uploadDrawing).not.toHaveBeenCalled();
});

it('does not upload a superseded reservation when rendering completes late', async () => {
  let finish!: (png: Blob) => void;
  vi.mocked(drawbluffRenderer.renderDrawing).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const uploadDrawing = vi.fn();
  link.dispatch.mockImplementation(reserveAccepted());
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });
  await userEvent.click(screen.getByTestId('test-drawing'));
  lockDrawing();
  await waitFor(() => expect(drawbluffRenderer.renderDrawing).toHaveBeenCalledOnce());
  publish(reservedView('another-reservation'), 3);
  await act(async () => finish(new Blob(['old'])));
  expect(uploadDrawing).not.toHaveBeenCalled();
  expect(roomCommands?.holds('any')).toBe(false);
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
  lockDrawing();

  await waitFor(() => expect(showErrorToast).toHaveBeenCalledTimes(1));
  expect(showErrorToast).toHaveBeenCalledWith('提交画作失败', '提交画作失败，请重试');
  expect(screen.queryByTestId('test-drawing')).toBeNull();
  expect(screen.queryByText('画好了')).not.toBeInTheDocument();

  uploadDrawing.mockResolvedValueOnce(uploaded(submittedView()));
  await userActions.click(screen.getByRole('button', { name: '重新上传' }));
  await waitFor(() => expect(uploadDrawing).toHaveBeenCalledTimes(2));
  expect(showErrorToast).toHaveBeenCalledTimes(1);
});

it('neither renders nor uploads when the reservation is rejected, and presents it once by its label', async () => {
  const userActions = userEvent.setup();
  const uploadDrawing = vi.fn();
  link.dispatch.mockImplementation(async () => rejectedRoomCommand('drawbluff_phase_invalid'));
  renderRoom({ readDrawingDataUri: vi.fn(), uploadDrawing });

  await userActions.click(screen.getByTestId('test-drawing'));
  lockDrawing();

  await waitFor(() => expect(showNoticeToast).toHaveBeenCalledTimes(1));
  expect(showNoticeToast).toHaveBeenCalledWith('预留画作失败', '当前阶段不能执行此操作');
  const taskId = link.dispatch.mock.calls[0]?.[1].taskId;
  expect(taskId).toBeUndefined();
  expect(link.dispatch).toHaveBeenCalledWith(
    { type: 'drawbluff.drawing.reserve', gameSequence: state.gameSequence, round: 1 },
    { controlledSeat: null, label: '预留画作', durable: false, taskId },
  );
  expect(drawbluffRenderer.renderDrawing).not.toHaveBeenCalled();
  expect(uploadDrawing).not.toHaveBeenCalled();
  expect(showErrorToast).not.toHaveBeenCalled();
  expect(screen.queryByTestId('test-drawing')).toBeNull();
});
