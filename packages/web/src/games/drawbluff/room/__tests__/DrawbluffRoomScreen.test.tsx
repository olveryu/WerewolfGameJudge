import {
  type DrawbluffState,
  type DrawbluffView,
  getDrawbluffViewModel,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

import { KeyGroupProvider } from '@/components/keyGroup';
import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight } from '@/components/keyPress';
import type { DrawingElement } from '@/features/drawing/model/drawing';
import type { DrawingMediaTransport } from '@/features/drawing/services/createDrawingMediaTransport';
import type { RoomRound } from '@/features/room/model/roomDirectoryActions';
import type { DrawbluffRoomSession } from '@/games/drawbluff/model/DrawbluffRoomSession';
import { ApiError } from '@/platform/http/ApiError';
import {
  buildDrawbluffTestLobby,
  endDrawbluffTestGame,
  playDrawbluffTestGameToStage,
  startDrawbluffTestGame,
} from '@/test-utils/drawbluffState';
import { testKeyGroup } from '@/test-utils/keyGroup';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';
import { TESTIDS } from '@/testids';

import { drawbluffReview } from '../../review/drawbluffReview';
import { DrawbluffRoomScreen } from '../DrawbluffRoomScreen';
import { createDrawbluffStageHud } from '../drawbluffStageHud';

let state: DrawbluffState = buildDrawbluffTestLobby();
let effectiveSeat = 0;
let isHost = true;
let flight: KeyGroupFlight = IDLE_KEY_GROUP_FLIGHT;
const dispatch = vi.fn(async () => {
  throw new Error('Public preview must not submit commands');
});
const session: DrawbluffRoomSession = {
  getSnapshot: () => {
    throw new Error('Screen fixture does not connect');
  },
  subscribe: () => () => undefined,
  connect: vi.fn(async () => undefined),
  dispatch,
  retryNow: vi.fn(),
  close: vi.fn(),
};

vi.mock('@/features/room/components/RoomEntryBoundary', () => ({
  RoomEntryBoundary: ({ children }: { children: (entry: null) => ReactNode }) => children(null),
}));
vi.mock('@/features/room/components/RoomShell', () => ({
  RoomShell: ({
    content,
    gameOverlays,
    directory,
    phaseLabel,
    round,
  }: {
    content: {
      kind: string;
      beforeSeatBoard?: ReactNode;
      element?: ReactNode;
    };
    gameOverlays: ReactNode;
    directory: {
      guide: { label: string; press: { kind: 'open'; onPress: () => void } };
      manual: readonly { label: string; press: { kind: 'open'; onPress: () => void } }[];
      openConfiguration: (() => void) | null;
    };
    phaseLabel: string | null;
    round: RoomRound;
  }) => (
    <KeyGroupProvider group={testKeyGroup(flight)}>
      <section aria-label="房间内容" data-kind={content.kind}>
        {phaseLabel && <span data-testid="phase-label">{phaseLabel}</span>}
        {round.seatCall && (
          <span data-testid="lobby-action">{`${round.seatCall.label} · ${round.seatCall.occupiedSeats}`}</span>
        )}
        {content.beforeSeatBoard}
        {content.element}
        {[directory.guide, ...directory.manual].map((entry) => (
          <button key={entry.label} onClick={entry.press.onPress}>
            {entry.label}
          </button>
        ))}
        {directory.openConfiguration && (
          <button onClick={directory.openConfiguration}>本局配置</button>
        )}
        {gameOverlays}
      </section>
    </KeyGroupProvider>
  ),
}));
const SEATS = seatSource([0, 1, 2, 3].map((seat) => seatViewModel(seat)));

/** The real stage bar over the four-seat board, as the hook builds it for in-play phases. */
function stageHudFor(view: DrawbluffView) {
  return view.phase.kind === 'playing' && view.match !== null
    ? createDrawbluffStageHud({ match: view.match, seats: SEATS })
    : null;
}

vi.mock('../hooks/useDrawbluffRoomState', () => ({
  useDrawbluffRoomState: () => ({
    state: projectDrawbluffStateForUser(state, 'host'),
    stageHud: stageHudFor(projectDrawbluffStateForUser(state, 'host')),
    viewModel: getDrawbluffViewModel(state, effectiveSeat),
    // The ranking reads avatars from the seat board: every seat of the four-seat lobby is taken.
    shellModel: { seats: { source: SEATS } },
    reviewOverlay: null,
    roleViewing: {
      isOpen: false,
      entrance: 'review',
      acknowledgeKey: { onClick: vi.fn() },
      open: vi.fn(),
    },
    remainingSeconds: null,
    isOverdue: false,
    isHost,
    effectiveSeat,
    controlledSeat: effectiveSeat === 0 ? null : effectiveSeat,
    roomCode: '1234',
    session,
    commands: testKeyGroup(),
    submit: vi.fn(),
  }),
}));

vi.mock('@/features/drawing/components/DrawingCanvas', () => ({
  DrawingCanvas: ({
    elements,
    onElementComplete,
    onElementChange,
  }: {
    elements: readonly DrawingElement[];
    onElementComplete: (element: DrawingElement) => void;
    onElementChange: (element: DrawingElement) => void;
  }) => (
    <>
      <button
        data-testid="test-drawing"
        onClick={() =>
          onElementComplete({
            id: 'stroke',
            kind: 'brush',
            color: '#171717',
            width: 5,
            points: [{ x: 0, y: 0 }],
          })
        }
      >
        {elements.length}
      </button>
      <button
        data-testid="test-in-progress"
        onClick={() =>
          onElementChange({
            id: 'partial',
            kind: 'brush',
            color: '#171717',
            width: 5,
            points: [{ x: 0, y: 0 }],
          })
        }
      >
        Start stroke
      </button>
    </>
  ),
}));

function roomElement(media?: DrawingMediaTransport<DrawbluffView>) {
  return (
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
        session={session}
        review={drawbluffReview}
        media={media}
      />
    </MemoryRouter>
  );
}

function renderRoom(media?: DrawingMediaTransport<DrawbluffView>) {
  return render(roomElement(media));
}

afterEach(() => {
  effectiveSeat = 0;
  isHost = true;
  flight = IDLE_KEY_GROUP_FLIGHT;
});

it('preserves each seat’s drawing draft when taking over a bot', async () => {
  const user = userEvent.setup();
  state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'drawing',
  );
  const view = renderRoom();
  await user.click(screen.getByTestId('test-drawing'));
  expect(screen.getByTestId('test-drawing')).toHaveTextContent('1');
  await user.click(screen.getByTestId('test-in-progress'));
  effectiveSeat = 2;
  view.rerender(roomElement());
  expect(screen.getByTestId('test-drawing')).toHaveTextContent('0');
  await user.click(screen.getByTestId('test-drawing'));
  effectiveSeat = 0;
  view.rerender(roomElement());
  expect(screen.getByTestId('test-drawing')).toHaveTextContent('2');
  effectiveSeat = 2;
  view.rerender(roomElement());
  expect(screen.getByTestId('test-drawing')).toHaveTextContent('1');
});

it('keeps the artwork loaded when the same picture moves from writing to voting and reveal', async () => {
  const started = startDrawbluffTestGame(buildDrawbluffTestLobby());
  state = playDrawbluffTestGameToStage(started, 'writing');
  const readDrawingDataUri = vi.fn().mockResolvedValue('data:image/png;base64,AA==');
  const media = { readDrawingDataUri, uploadDrawing: vi.fn() };
  const view = renderRoom(media);
  await screen.findByRole('img', { name: '1号 房主的画' });
  state = playDrawbluffTestGameToStage(started, 'voting');
  view.rerender(roomElement(media));
  expect(screen.getByRole('img', { name: '1号 房主的画' })).toBeInTheDocument();
  state = playDrawbluffTestGameToStage(started, 'reveal');
  view.rerender(roomElement(media));
  expect(screen.getByRole('img', { name: '1号 房主的画' })).toBeInTheDocument();
  expect(readDrawingDataUri).toHaveBeenCalledTimes(1);
});

it('freezes the answer field and voting choices while a command is in flight', () => {
  const started = startDrawbluffTestGame(buildDrawbluffTestLobby());
  effectiveSeat = 2;
  state = playDrawbluffTestGameToStage(started, 'writing');
  flight = { inFlight: true, pendingKey: 'drawbluff-submit' };
  const media = {
    readDrawingDataUri: vi.fn().mockResolvedValue('data:image/png;base64,AA=='),
    uploadDrawing: vi.fn(),
  };
  const view = renderRoom(media);
  expect(screen.getByRole('textbox', { name: '编一个能骗到大家的答案' })).toHaveAttribute(
    'readonly',
  );
  state = playDrawbluffTestGameToStage(started, 'voting');
  view.rerender(roomElement(media));
  expect(screen.getByRole('button', { name: '第1轮题目0' })).toBeDisabled();
});

it('preserves unfinished answers separately for each controlled seat', async () => {
  const user = userEvent.setup();
  state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'writing',
  );
  effectiveSeat = 2;
  const media = {
    readDrawingDataUri: vi.fn().mockResolvedValue('data:image/png;base64,AA=='),
    uploadDrawing: vi.fn(),
  };
  const view = renderRoom(media);
  await user.type(screen.getByRole('textbox', { name: '编一个能骗到大家的答案' }), '兔子');
  effectiveSeat = 3;
  view.rerender(roomElement(media));
  expect(screen.getByRole('textbox', { name: '编一个能骗到大家的答案' })).toHaveValue('');
  await user.type(screen.getByRole('textbox', { name: '编一个能骗到大家的答案' }), '小狗');
  effectiveSeat = 2;
  view.rerender(roomElement(media));
  expect(screen.getByRole('textbox', { name: '编一个能骗到大家的答案' })).toHaveValue('兔子');
});

it('provides the lobby status and action to the room shell', () => {
  state = buildDrawbluffTestLobby();
  renderRoom();
  expect(screen.getByTestId('phase-label')).toHaveTextContent('待开局');
  expect(screen.getByTestId('lobby-action')).toHaveTextContent('开始游戏 · 4');
});

it('shows only the current player’s three private word choices', () => {
  state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'wordSelect',
  );
  renderRoom();
  expect(screen.getByRole('heading', { name: '选一个题目来画' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '第1轮题目0' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '第1轮题目0-1' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '第1轮题目0-2' })).toBeInTheDocument();
  expect(screen.queryByText('第1轮题目1')).not.toBeInTheDocument();
});

it('confirms the chosen word on the waiting card instead of the choice', () => {
  state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'wordSelect',
  );
  const match = state.match;
  if (match === null) throw new Error('fixture has no match');
  state = {
    ...state,
    match: {
      ...match,
      wordChoices: match.wordChoices.map((entry) =>
        entry.seat === 0 ? { ...entry, selected: entry.options[1] ?? null } : entry,
      ),
    },
  };
  renderRoom();
  const card = screen.getByTestId(TESTIDS.drawbluffWaitingCard);
  expect(card).toHaveTextContent('题目选好了');
  expect(card).toHaveTextContent('第1轮题目0-1');
  expect(screen.queryByRole('heading', { name: '选一个题目来画' })).not.toBeInTheDocument();
});

it('shows a retryable image failure and loads the image after retry', async () => {
  const user = userEvent.setup();
  state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'writing',
  );
  const readDrawingDataUri = vi
    .fn()
    .mockRejectedValueOnce(new Error('network failed'))
    .mockResolvedValue('data:image/png;base64,AA==');
  renderRoom({ readDrawingDataUri, uploadDrawing: vi.fn() });
  expect(await screen.findByText('画作加载失败。')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByRole('img', { name: '1号 房主的画' })).toHaveAttribute(
    'src',
    'data:image/png;base64,AA==',
  );
  expect(readDrawingDataUri).toHaveBeenCalledTimes(2);
});

it('explains that an expired drawing cannot be retried', async () => {
  state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'writing',
  );
  renderRoom({
    readDrawingDataUri: vi
      .fn()
      .mockRejectedValue(new ApiError({ kind: 'http', path: '/media', status: 410 })),
    uploadDrawing: vi.fn(),
  });
  expect(await screen.findByText('画作已过期。')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument();
});

it('reveals fake-answer authors only after voting', () => {
  const started = startDrawbluffTestGame(buildDrawbluffTestLobby());
  state = playDrawbluffTestGameToStage(started, 'voting');
  const view = renderRoom({
    readDrawingDataUri: vi.fn().mockResolvedValue('data:image/png;base64,AA=='),
    uploadDrawing: vi.fn(),
  });
  expect(screen.queryByText('「假答案1」由 2号 小明 编写')).not.toBeInTheDocument();
  view.unmount();
  state = playDrawbluffTestGameToStage(started, 'reveal');
  renderRoom({
    readDrawingDataUri: vi.fn().mockResolvedValue('data:image/png;base64,AA=='),
    uploadDrawing: vi.fn(),
  });
  expect(screen.getByText('「假答案1」由 2号 小明 编写')).toBeInTheDocument();
});

it('gives the host the continue key at the reveal and everyone else the viewer notice', () => {
  const started = startDrawbluffTestGame(buildDrawbluffTestLobby());
  state = playDrawbluffTestGameToStage(started, 'reveal');
  const media = {
    readDrawingDataUri: vi.fn().mockResolvedValue('data:image/png;base64,AA=='),
    uploadDrawing: vi.fn(),
  };
  const view = renderRoom(media);
  expect(screen.getByRole('button', { name: '继续' })).toBeInTheDocument();
  expect(screen.queryByTestId(TESTIDS.drawbluffViewerNotice)).not.toBeInTheDocument();
  view.unmount();
  isHost = false;
  renderRoom(media);
  expect(screen.queryByRole('button', { name: '继续' })).not.toBeInTheDocument();
  expect(screen.getByTestId(TESTIDS.drawbluffViewerNotice)).toHaveTextContent('等待房主继续');
});

it('opens the same guide in the room without navigating', async () => {
  const user = userEvent.setup();
  state = buildDrawbluffTestLobby();
  renderRoom();
  await user.click(screen.getByRole('button', { name: '玩法' }));
  expect(screen.getByRole('dialog', { name: '画里有话玩法' })).toBeInTheDocument();
  expect(screen.getByText('坐满开局')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '关闭详情' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await user.click(screen.getByRole('button', { name: '玩法' }));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('offers the guide and the configuration to the menu while playing and after ending', async () => {
  const user = userEvent.setup();
  const lobby = buildDrawbluffTestLobby();
  state = startDrawbluffTestGame(lobby);
  const view = renderRoom();
  await user.click(screen.getByRole('button', { name: '本局配置' }));
  const configuration = screen.getByRole('dialog', { name: '本局配置' });
  expect(configuration).toHaveTextContent('画里有话');
  expect(configuration).toHaveTextContent('每人作画轮数');
  expect(configuration).toHaveTextContent('1 轮');
  expect(screen.getByTestId(TESTIDS.drawbluffWaitingCard)).toHaveTextContent('正在准备题目');
  await user.click(screen.getByRole('button', { name: '关闭详情' }));
  await user.click(screen.getByRole('button', { name: '玩法' }));
  expect(screen.getByRole('dialog', { name: '画里有话玩法' })).toBeInTheDocument();
  state = endDrawbluffTestGame(state);
  view.unmount();
  renderRoom();
  expect(screen.getByRole('button', { name: '本局配置' })).toBeInTheDocument();
});
