import {
  type DrawbluffCommand,
  drawbluffEngine,
  drawbluffStageLimit,
  type DrawbluffState,
  type DrawbluffView,
  getDrawbluffViewModel,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';
import { render, screen, waitFor, within } from '@testing-library/react';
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
  driveDrawbluffSystemCommand,
  driveDrawbluffTestCommand,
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
let effectiveSeat: number | null = 0;
let isHost = true;
let flight: KeyGroupFlight = IDLE_KEY_GROUP_FLIGHT;
let remainingSeconds: number | null = null;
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
    ? createDrawbluffStageHud({
        match: view.match,
        seats: SEATS,
        remainingSeconds,
        stageLimitSeconds: drawbluffStageLimit(view.config, view.match.stage),
      })
    : null;
}

vi.mock('../hooks/useDrawbluffRoomState', () => ({
  useDrawbluffRoomState: () => ({
    state: projectDrawbluffStateForUser(state, 'host'),
    stageHud: stageHudFor(projectDrawbluffStateForUser(state, 'host')),
    viewModel: getDrawbluffViewModel(state, effectiveSeat),
    // The ranking reads avatars from the seat board: every seat of the four-seat lobby is taken.
    shellModel: { seats: { source: SEATS }, connection: { status: { kind: 'live' } } },
    reviewOverlay: null,
    roleViewing: {
      isOpen: false,
      entrance: 'review',
      acknowledgeKey: { onClick: vi.fn() },
      open: vi.fn(),
    },
    remainingSeconds,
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

import { storage } from '@/platform/storage/localStorage';
afterEach(() => {
  for (const key of storage.keys('stage-work:')) storage.remove(key);
  effectiveSeat = 0;
  isHost = true;
  flight = IDLE_KEY_GROUP_FLIGHT;
  remainingSeconds = null;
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

it.each(['in flight', 'expired'])(
  'freezes the answer field and voting choices when %s',
  (reason) => {
    const started = startDrawbluffTestGame(buildDrawbluffTestLobby());
    effectiveSeat = 2;
    state = playDrawbluffTestGameToStage(started, 'writing');
    if (reason === 'expired') remainingSeconds = 0;
    else flight = { inFlight: true, pendingKey: 'drawbluff-submit' };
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
  },
);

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

it('keeps the full long prompt as the choice name without its decorative seal', () => {
  const prompt = '穿着黄色雨衣的小企鹅在下雪的夜晚撑着一把红色雨伞等最后一班公交车';
  state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'wordSelect',
    { promptFor: ({ seat }) => (seat === 0 ? prompt : `候选题${seat}`) },
  );
  renderRoom();
  const choice = screen.getByRole('button', { name: prompt });
  expect(choice.textContent).toBe(prompt);
  expect(screen.queryByText('候选题1')).not.toBeInTheDocument();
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
  expect(screen.getByRole('button', { name: '重试' })).toHaveAttribute('data-variant', 'secondary');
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
  expect(screen.queryByTestId(TESTIDS.drawbluffReveal)).not.toBeInTheDocument();
  expect(screen.queryByText(/小明）/)).not.toBeInTheDocument();
  view.unmount();
  state = playDrawbluffTestGameToStage(started, 'reveal');
  renderRoom({
    readDrawingDataUri: vi.fn().mockResolvedValue('data:image/png;base64,AA=='),
    uploadDrawing: vi.fn(),
  });
  const reveal = within(screen.getByTestId(TESTIDS.drawbluffReveal));
  expect(reveal.getByText('3 条假答案没人选')).toBeInTheDocument();
  expect(reveal.queryByText('假答案1')).not.toBeInTheDocument();
  expect(reveal.getByRole('region', { name: '本张揭晓' })).toHaveAttribute('tabindex', '0');
  expect(reveal.getByText('真正的题目')).toBeInTheDocument();
});

const MEDIA = () => ({
  readDrawingDataUri: vi.fn().mockResolvedValue('data:image/png;base64,AA=='),
  uploadDrawing: vi.fn(),
});

/** One command as the host taking over `seat` (a bot of the default lobby). */
function actAsBot(from: DrawbluffState, seat: number, command: DrawbluffCommand): DrawbluffState {
  const decision = drawbluffEngine.decide(from, command, {
    actor: { kind: 'user', userId: 'host' },
    controlledSeat: seat,
    nowMs: 1000,
    commandId: `${command.type}:${seat}`,
    randomSeed: `${command.type}:${seat}`,
  });
  if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
  return decision.events.reduce(drawbluffEngine.evolve, from);
}

function pictureFields(from: DrawbluffState) {
  if (from.match === null) throw new Error('Missing match');
  return {
    gameSequence: from.gameSequence,
    round: from.match.round,
    pictureIndex: from.match.pictureIndex,
  };
}

it('shows the artist their word over their own picture, with no caption, chips or composer', async () => {
  // Picture 0 is the host's: seat 0 is its artist.
  state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'writing',
  );
  renderRoom(MEDIA());
  await screen.findByRole('img', { name: '1号 房主的画' });
  const task = within(screen.getByTestId(TESTIDS.drawbluffAnswerTask));
  expect(task.getByText('大家在给你的画编答案')).toBeInTheDocument();
  expect(task.getByText('第1轮题目0')).toBeInTheDocument();
  expect(task.queryByRole('textbox')).not.toBeInTheDocument();
  expect(task.queryByRole('group', { name: '本轮互动' })).not.toBeInTheDocument();
  expect(task.queryByText('的画')).not.toBeInTheDocument();
});

it('shows a spectator whose picture it is, without chips or a footer', async () => {
  state = playDrawbluffTestGameToStage(startDrawbluffTestGame(buildDrawbluffTestLobby()), 'voting');
  effectiveSeat = null;
  isHost = false;
  renderRoom(MEDIA());
  await screen.findByRole('img', { name: '1号 房主的画' });
  const task = within(screen.getByTestId(TESTIDS.drawbluffVoteTask));
  expect(task.getByText('找出真正的题目')).toBeInTheDocument();
  expect(task.getByText('房主的画')).toBeInTheDocument();
  expect(task.queryByRole('group', { name: '本轮互动' })).not.toBeInTheDocument();
  expect(task.queryByRole('button', { name: '确认选择' })).not.toBeInTheDocument();
  // The answers read as a plain list: nothing looks pressable to someone who cannot vote.
  expect(task.getAllByRole('listitem')).toHaveLength(4);
  expect(task.queryByRole('button', { name: /假答案/ })).not.toBeInTheDocument();
});

it('credits the current artist and keeps the reaction choices and answer count available', async () => {
  state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'writing',
  );
  effectiveSeat = 2;
  renderRoom(MEDIA());
  await screen.findByRole('img', { name: '1号 房主的画' });
  const task = within(screen.getByTestId(TESTIDS.drawbluffAnswerTask));
  expect(task.getByText('编一个假答案')).toBeInTheDocument();
  expect(task.getByText('房主的画')).toBeInTheDocument();
  expect(task.getByText('0/32')).toBeInTheDocument();
  const chips = task.getByRole('group', { name: '本轮互动' });
  expect(within(chips).getAllByRole('button')).toHaveLength(3);
  expect(task.getByRole('textbox', { name: '编一个能骗到大家的答案' })).toBeInTheDocument();
  expect(task.getByRole('button', { name: '完成编辑' })).toBeDisabled();
});

it('gives the guesser’s heading room to the picture while the keyboard is open', async () => {
  const viewport = window.visualViewport;
  if (viewport === null) throw new Error('test setup provides a visual viewport');
  // The visual viewport ends 300px above the frame, as an open keyboard does.
  vi.spyOn(viewport, 'height', 'get').mockReturnValue(500);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 0, y: 0, width: 390, height: 800 }),
  );
  try {
    state = playDrawbluffTestGameToStage(
      startDrawbluffTestGame(buildDrawbluffTestLobby()),
      'writing',
    );
    effectiveSeat = 2;
    renderRoom(MEDIA());
    const task = screen.getByTestId(TESTIDS.drawbluffAnswerTask);
    const heading = task.querySelector('.drawbluff-answer-heading');
    expect(heading).not.toHaveAttribute('data-keyboard');
    await userEvent
      .setup()
      .click(within(task).getByRole('textbox', { name: '编一个能骗到大家的答案' }));
    await waitFor(() => {
      expect(task.querySelector('.drawbluff-answer-heading')).toHaveAttribute('data-keyboard');
    });
  } finally {
    vi.restoreAllMocks();
  }
});

it('restores a local answer across remount and echoes the confirmed vote', async () => {
  const started = startDrawbluffTestGame(buildDrawbluffTestLobby());
  const writing = playDrawbluffTestGameToStage(started, 'writing');
  state = writing;
  effectiveSeat = 2;
  const media = MEDIA();
  const view = renderRoom(media);
  const user = userEvent.setup();
  await user.type(screen.getByTestId(TESTIDS.drawbluffAnswerInput), '兔子');
  view.unmount();
  state = actAsBot(writing, 2, {
    type: 'drawbluff.task.ready',
    ...pictureFields(writing),
    stage: 'writing',
    ready: true,
  });
  const remounted = renderRoom(media);
  expect(screen.getByTestId(TESTIDS.drawbluffAnswerSubmitted)).toHaveTextContent('已准备：兔子');
  remounted.unmount();

  const voting = playDrawbluffTestGameToStage(started, 'voting');
  const own = voting.match?.choices.find((choice) => choice.authorSeats.includes(3));
  if (own === undefined) throw new Error('Missing seat 3 answer');
  state = actAsBot(voting, 2, {
    type: 'drawbluff.vote.submit',
    ...pictureFields(voting),
    optionId: own.id,
  });
  renderRoom(media);
  expect(screen.getByTestId(TESTIDS.drawbluffVoteSubmitted)).toHaveTextContent('已投：假答案3');
  await user.click(screen.getByRole('button', { name: '假答案1' }));
  expect(screen.getByRole('button', { name: '确认改票' })).toBeEnabled();
  expect(dispatch).not.toHaveBeenCalled();
});

it('marks a guesser’s own answer and keeps 确认选择 off until a choice is picked', async () => {
  const user = userEvent.setup();
  state = playDrawbluffTestGameToStage(startDrawbluffTestGame(buildDrawbluffTestLobby()), 'voting');
  effectiveSeat = 2;
  renderRoom(MEDIA());
  const confirm = screen.getByRole('button', { name: '确认选择' });
  expect(confirm).toBeDisabled();
  expect(screen.getByRole('button', { name: /假答案2/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: /假答案2/ })).toHaveTextContent('你写的');
  await user.click(screen.getByRole('button', { name: '假答案3' }));
  expect(screen.getByRole('button', { name: '假答案3' })).toHaveAttribute('aria-pressed', 'true');
  expect(confirm).toBeEnabled();
});

it('explains a skipped vote when no fake answers arrived', () => {
  const started = startDrawbluffTestGame(buildDrawbluffTestLobby({ stageLimitSeconds: 60 }));
  state = driveDrawbluffSystemCommand(playDrawbluffTestGameToStage(started, 'writing'), {
    type: 'drawbluff.phase.settleExpired',
  });
  for (const seat of [1, 2, 3])
    state = driveDrawbluffTestCommand(state, {
      type: 'drawbluff.task.skip',
      ...pictureFields(state),
      stage: 'writing',
      seat,
    });
  renderRoom(MEDIA());
  expect(screen.getByTestId(TESTIDS.drawbluffReveal)).toHaveTextContent('无人提交假答案');
  expect(screen.getByTestId(TESTIDS.drawbluffNext)).toBeInTheDocument();
});

it('explains an empty final round instead of announcing winners', () => {
  const started = startDrawbluffTestGame(buildDrawbluffTestLobby({ stageLimitSeconds: 60 }));
  state = driveDrawbluffSystemCommand(playDrawbluffTestGameToStage(started, 'drawing'), {
    type: 'drawbluff.phase.settleExpired',
  });
  for (const seat of [0, 1, 2, 3])
    state = driveDrawbluffTestCommand(state, {
      type: 'drawbluff.task.skip',
      ...pictureFields(state),
      stage: 'drawing',
      seat,
    });
  renderRoom(MEDIA());
  expect(screen.getByTestId(TESTIDS.drawbluffEnded)).toHaveTextContent('本局无人交画');
});

it('names who each picked fake fooled at the reveal', () => {
  // Seat 2 falls for seat 3's fake; everyone else finds the truth.
  state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'reveal',
    {
      chooseVote: ({ seat, choices }) => {
        const pick = choices.find((choice) =>
          seat === 2 ? choice.authorSeats.includes(3) : !choice.authorSeats.length,
        );
        if (pick === undefined) throw new Error('Missing choice');
        return pick.id;
      },
    },
  );
  renderRoom(MEDIA());
  const fooled = within(screen.getByRole('list', { name: '假答案' }));
  const row = fooled.getByText('假答案3').closest('li');
  if (row === null) throw new Error('Missing picked row');
  expect(row).toHaveTextContent('骗到');
  const fooledSeat = getDrawbluffViewModel(state, 2).seats[2];
  if (fooledSeat === undefined) throw new Error('Missing seat 2');
  expect(row).toHaveTextContent(fooledSeat.displayName);
  expect(screen.getByText(/条假答案没人选/)).not.toHaveTextContent('假答案3');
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
