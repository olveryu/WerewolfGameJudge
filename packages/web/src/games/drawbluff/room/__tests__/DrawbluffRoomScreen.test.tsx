import {
  type DrawbluffCommand,
  drawbluffEngine,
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
/** The screen's command submit: accepts every command, so a test reads what was sent. */
const submit = vi.fn(async () => true);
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
    submit,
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
  submit.mockClear();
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
  // Everyone voted for the truth in this fixture, so every fake is unpicked: one line each names
  // its author by display name, without a seat number.
  const unpicked = reveal.getByText('假答案1').closest('li');
  if (unpicked === null) throw new Error('Missing unpicked line');
  expect(unpicked).toHaveTextContent('假答案1小明');
  expect(unpicked).not.toHaveTextContent('2号');
  expect(reveal.getByText('没人选')).toBeInTheDocument();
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
  expect(task.getByText('房主')).toBeInTheDocument();
  expect(task.queryByRole('group', { name: '本轮互动' })).not.toBeInTheDocument();
  expect(task.queryByRole('button', { name: '确认选择' })).not.toBeInTheDocument();
  // The answers read as a plain list: nothing looks pressable to someone who cannot vote.
  expect(task.getAllByRole('listitem')).toHaveLength(4);
  expect(task.queryByRole('button', { name: /假答案/ })).not.toBeInTheDocument();
});

it('gives a guesser the reaction chips on the caption and the composer in the footer', async () => {
  state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'writing',
  );
  effectiveSeat = 2;
  renderRoom(MEDIA());
  await screen.findByRole('img', { name: '1号 房主的画' });
  const task = within(screen.getByTestId(TESTIDS.drawbluffAnswerTask));
  expect(task.getByText('这画的是什么？')).toBeInTheDocument();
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

it('echoes a handed-in answer and vote from the projection, across a remount', async () => {
  const started = startDrawbluffTestGame(buildDrawbluffTestLobby());
  const writing = playDrawbluffTestGameToStage(started, 'writing');
  state = actAsBot(writing, 2, {
    type: 'drawbluff.answer.ready.set',
    ...pictureFields(writing),
    isReady: true,
    text: '兔子',
  });
  effectiveSeat = 2;
  const media = MEDIA();
  const view = renderRoom(media);
  expect(screen.getByTestId(TESTIDS.drawbluffAnswerSubmitted)).toHaveTextContent('答案已交：兔子');
  // Marked done, the field shows the answer the room holds, locked, beside 继续编辑.
  expect(screen.getByRole('textbox', { name: '编一个能骗到大家的答案' })).toHaveValue('兔子');
  expect(screen.getByRole('textbox', { name: '编一个能骗到大家的答案' })).toHaveAttribute(
    'readonly',
  );
  expect(screen.getByTestId(TESTIDS.drawbluffAnswerSubmit)).toHaveTextContent('继续编辑');
  // Another device or a refresh only sees the result: it does not take focus.
  expect(document.activeElement).toBe(document.body);
  view.unmount();
  const remounted = renderRoom(media);
  expect(screen.getByTestId(TESTIDS.drawbluffAnswerSubmitted)).toHaveTextContent('答案已交：兔子');
  remounted.unmount();

  const voting = playDrawbluffTestGameToStage(started, 'voting');
  const own = voting.match?.choices.find((choice) => choice.authorSeat === 3);
  if (own === undefined) throw new Error('Missing seat 3 answer');
  state = actAsBot(voting, 2, {
    type: 'drawbluff.vote.submit',
    ...pictureFields(voting),
    optionId: own.id,
  });
  renderRoom(media);
  // A vote is the pressed choice; 修改投票 stays off until another one is picked.
  expect(screen.getByRole('button', { name: '假答案3' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByTestId(TESTIDS.drawbluffVoteSubmit)).toHaveTextContent('修改投票');
  expect(screen.getByTestId(TESTIDS.drawbluffVoteSubmit)).toBeDisabled();
  expect(document.activeElement).toBe(document.body);
});

it('sends the fake answer with 完成编辑 and takes it back with 继续编辑', async () => {
  const user = userEvent.setup();
  const writing = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'writing',
  );
  state = writing;
  effectiveSeat = 2;
  const media = MEDIA();
  const view = renderRoom(media);
  await user.type(screen.getByRole('textbox', { name: '编一个能骗到大家的答案' }), ' 兔子 ');
  await user.click(screen.getByRole('button', { name: '完成编辑' }));
  expect(submit).toHaveBeenCalledWith(
    '完成编辑',
    {
      type: 'drawbluff.answer.ready.set',
      ...pictureFields(writing),
      isReady: true,
      text: '兔子',
    },
    expect.objectContaining({ controlledSeat: 2 }),
  );
  view.unmount();

  // The room took it: the field locks and the key withdraws it.
  state = actAsBot(writing, 2, {
    type: 'drawbluff.answer.ready.set',
    ...pictureFields(writing),
    isReady: true,
    text: '兔子',
  });
  renderRoom(media);
  await user.click(screen.getByRole('button', { name: '继续编辑' }));
  expect(submit).toHaveBeenLastCalledWith(
    '继续编辑',
    { type: 'drawbluff.answer.ready.set', ...pictureFields(writing), isReady: false },
    expect.objectContaining({ controlledSeat: 2 }),
  );
});

it('shows the shared countdown beside 继续编辑 once every guesser’s answer is done', () => {
  const writing = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'writing',
  );
  const answer = (text: string): DrawbluffCommand => ({
    type: 'drawbluff.answer.ready.set',
    ...pictureFields(writing),
    isReady: true,
    text,
  });
  let done = driveDrawbluffTestCommand(writing, answer('鸭子'), 'u1');
  done = actAsBot(done, 2, answer('兔子'));
  done = actAsBot(done, 3, answer('猫'));
  if (done.match === null) throw new Error('Missing match');
  // Every answer is in: the countdown runs (re-anchored to the test clock).
  state = { ...done, match: { ...done.match, deadlineAt: Date.now() + 3000 } };
  effectiveSeat = 2;
  renderRoom(MEDIA());
  expect(screen.getByTestId(TESTIDS.roomReadySettleCountdown)).toHaveTextContent(
    /已全部完成，\d 秒后交稿/,
  );
  expect(screen.getByRole('button', { name: '继续编辑' })).toBeEnabled();
  // The status bar keeps progress only: the countdown is not a bar timer.
  expect(stageHudFor(projectDrawbluffStateForUser(state, 'host'))?.timer).toBeNull();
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

it('changes a vote with 修改投票 and moves focus to the voted choice once accepted', async () => {
  const user = userEvent.setup();
  const voting = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'voting',
  );
  const fake = voting.match?.choices.find((choice) => choice.authorSeat === 3);
  const truth = voting.match?.choices.find((choice) => choice.authorSeat === null);
  if (fake === undefined || truth === undefined) throw new Error('Missing choices');
  const voteFor = (optionId: string): DrawbluffCommand => ({
    type: 'drawbluff.vote.submit',
    ...pictureFields(voting),
    optionId,
  });
  state = actAsBot(voting, 2, voteFor(fake.id));
  effectiveSeat = 2;
  const view = renderRoom(MEDIA());
  const key = screen.getByTestId(TESTIDS.drawbluffVoteSubmit);
  // No hint line: the pressed choice and the key say it.
  expect(screen.queryByText(/已投/)).not.toBeInTheDocument();
  expect(key).toHaveTextContent('修改投票');
  expect(key).toBeDisabled();

  await user.click(screen.getByRole('button', { name: '第1轮题目0' }));
  expect(screen.getByRole('button', { name: '第1轮题目0' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(screen.getByRole('button', { name: '假答案3' })).toHaveAttribute('aria-pressed', 'false');
  expect(key).toBeEnabled();
  // Picking the cast vote again is no change, so the key turns off again.
  await user.click(screen.getByRole('button', { name: '假答案3' }));
  expect(key).toBeDisabled();
  await user.click(screen.getByRole('button', { name: '第1轮题目0' }));

  // 修改投票 sends the new pick for the controlled seat, and not as a durable command: it can change.
  await user.click(key);
  expect(submit).toHaveBeenCalledExactlyOnceWith('修改投票', voteFor(truth.id), {
    controlledSeat: 2,
    actionKey: expect.any(String) as unknown,
  });
  // Once the projection carries the accepted vote the key is off, so focus moves to the choice.
  state = actAsBot(state, 2, voteFor(truth.id));
  view.rerender(roomElement(MEDIA()));
  expect(key).toBeDisabled();
  expect(screen.getByRole('button', { name: '第1轮题目0' })).toHaveFocus();
});

it('counts down to the reveal once every guesser has voted and keeps votes changeable', async () => {
  const user = userEvent.setup();
  const voting = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'voting',
  );
  const truth = voting.match?.choices.find((choice) => choice.authorSeat === null);
  if (truth === undefined) throw new Error('Missing the true answer');
  const vote: DrawbluffCommand = {
    type: 'drawbluff.vote.submit',
    ...pictureFields(voting),
    optionId: truth.id,
  };
  // The last vote lands now, so the shared countdown is running when the screen renders.
  const twoVoted = actAsBot(driveDrawbluffTestCommand(voting, vote, 'u1'), 2, vote);
  state = driveDrawbluffTestCommand(twoVoted, vote, 'host', 3, Date.now());
  effectiveSeat = 2;
  renderRoom(MEDIA());
  expect(screen.getByTestId(TESTIDS.drawbluffVoteCountdown)).toHaveTextContent(
    /^已全部投票，\d 秒后揭晓$/,
  );
  expect(screen.queryByTestId(TESTIDS.stageSettleRescue)).not.toBeInTheDocument();
  // The votes stay open until the settle.
  await user.click(screen.getByRole('button', { name: '假答案3' }));
  expect(screen.getByTestId(TESTIDS.drawbluffVoteSubmit)).toBeEnabled();
});

it('gives the artist and a spectator no footer before every guesser has voted', () => {
  state = playDrawbluffTestGameToStage(startDrawbluffTestGame(buildDrawbluffTestLobby()), 'voting');
  for (const seat of [0, null]) {
    effectiveSeat = seat;
    const view = renderRoom(MEDIA());
    expect(
      screen.getByTestId(TESTIDS.drawbluffVoteTask).querySelector('.room-task-frame-footer'),
    ).toBeNull();
    view.unmount();
  }
});

it('offers the host the rescue once the reveal is overdue', async () => {
  const user = userEvent.setup();
  const voting = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'voting',
  );
  const truth = voting.match?.choices.find((choice) => choice.authorSeat === null);
  if (truth === undefined) throw new Error('Missing the true answer');
  const vote: DrawbluffCommand = {
    type: 'drawbluff.vote.submit',
    ...pictureFields(voting),
    optionId: truth.id,
  };
  state = actAsBot(actAsBot(driveDrawbluffTestCommand(voting, vote, 'u1'), 2, vote), 3, vote);
  expect(state.match?.deadlineAt).not.toBeNull();
  effectiveSeat = 2;
  renderRoom(MEDIA());
  // The fixture's countdown ended long ago: the settle is overdue and the host may re-drive it.
  expect(screen.queryByTestId(TESTIDS.drawbluffVoteCountdown)).not.toBeInTheDocument();
  expect(screen.getByText('正在揭晓答案…')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '重新推进' }));
  expect(submit).toHaveBeenCalledExactlyOnceWith(
    '重新推进',
    { type: 'drawbluff.phase.retrySettle' },
    { actionKey: expect.any(String) as unknown },
  );
});

it('names who each picked fake fooled at the reveal', () => {
  // Seat 2 falls for seat 3's fake; everyone else finds the truth.
  state = playDrawbluffTestGameToStage(
    startDrawbluffTestGame(buildDrawbluffTestLobby()),
    'reveal',
    {
      chooseVote: ({ seat, choices }) => {
        const pick = choices.find((choice) =>
          seat === 2 ? choice.authorSeat === 3 : choice.authorSeat === null,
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
  expect(screen.getByText('没人选').closest('li')).not.toHaveTextContent('假答案3');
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
