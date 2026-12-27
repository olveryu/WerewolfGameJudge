import {
  type DecryptoCommand,
  decryptoEngine,
  type DecryptoState,
  getDecryptoViewModel,
} from '@game-judge/game-engine/games/decrypto/public';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactElement, type ReactNode, useState } from 'react';
import { MemoryRouter } from 'react-router';

import { KeyGroupProvider } from '@/components/keyGroup';
import { IDLE_KEY_GROUP_FLIGHT } from '@/components/keyPress';
import type { RoomStageHudRenderer } from '@/features/room/components/RoomStageHud';
import type { RoomKeyPress } from '@/features/room/model/RoomAction';
import type { RoomRound } from '@/features/room/model/roomDirectoryActions';
import type { DecryptoRoomSession } from '@/games/decrypto/model/DecryptoRoomSession';
import {
  advanceDecryptoTestReveal,
  buildDecryptoRoundCompleteTestGame,
  buildDecryptoSecondRoundTestGame,
  buildDecryptoTestLobby,
  buildDecryptoTiebreakSubmitTestGame,
  buildDecryptoTiebreakTestGame,
  decryptoTestSeat,
  driveDecryptoTestCommand,
  endDecryptoTestGame,
  prepareDecryptoTestGame,
  startDecryptoTestGame,
  submitDecryptoTestAsSeat,
  submitDecryptoTestClues,
  submitDecryptoTestGuesses,
  toDecryptoTestView,
} from '@/test-utils/decryptoState';
import { readyRoomKeyPress, testKeyGroup } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { decryptoReview } from '../../review/decryptoReview';
import { DecryptoRoomScreen } from '../DecryptoRoomScreen';

vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showNoticeToast: vi.fn(),
}));

let state: DecryptoState = buildDecryptoTestLobby();
let viewerSeat: number | null = 0;
let controlledSeat: number | null = null;
let isTakeoverLoading = false;
let isTakeoverMissing = false;
let hasTakeoverError = false;
let isHost = true;
let commandInFlight = false;
const submit = vi.fn();
const retryTakeover = vi.fn();
const dispatch = vi.fn(async () => {
  throw new Error('Public preview must not submit commands');
});
const taskId: unknown = expect.stringMatching(/^[0-9a-f-]{36}$/);
const session: DecryptoRoomSession = {
  getSnapshot: () => {
    throw new Error('Screen fixture does not connect');
  },
  subscribe: () => () => undefined,
  connect: vi.fn(async () => undefined),
  dispatch,
  retryNow: vi.fn(),
  close: vi.fn(),
};
beforeEach(() => {
  state = buildDecryptoTestLobby();
  viewerSeat = 0;
  controlledSeat = null;
  isTakeoverLoading = false;
  isTakeoverMissing = false;
  hasTakeoverError = false;
  isHost = true;
  commandInFlight = false;
  submit.mockClear();
  retryTakeover.mockClear();
  vi.mocked(showNoticeToast).mockClear();
});

afterEach(() => {
  cleanup();
});

/** Stands in for the shared HUD: its toggle keeps local state, as the roster drawer does. */
function HudProbe({ children }: { readonly children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div data-testid="stage-hud">
      <button aria-expanded={isOpen} onClick={() => setIsOpen((open) => !open)}>
        名单
      </button>
      {children}
    </div>
  );
}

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
      bottomSummary?: ReactNode;
      element?: ReactElement | ((renderHud: RoomStageHudRenderer) => ReactElement);
    };
    gameOverlays: ReactNode;
    directory: {
      guide: { label: string; press: RoomKeyPress };
      manual: readonly { label: string; press: RoomKeyPress }[];
      openConfiguration: (() => void) | null;
    };
    phaseLabel: string | null;
    round: RoomRound;
  }) => (
    // The real shell provides the room's key group to everything it renders.
    <KeyGroupProvider
      group={testKeyGroup(
        commandInFlight ? { inFlight: true, pendingKey: 'other-command' } : IDLE_KEY_GROUP_FLIGHT,
      )}
    >
      <div role="group" aria-label="房间内容" data-kind={content.kind}>
        {phaseLabel && <span data-testid="phase-label">{phaseLabel}</span>}
        {round.seatCall && (
          <span data-testid="lobby-action">{`${round.seatCall.label} · ${round.seatCall.occupiedSeats}`}</span>
        )}
        {content.beforeSeatBoard}
        {content.bottomSummary}
        {typeof content.element === 'function'
          ? content.element((context) => <HudProbe>{context}</HudProbe>)
          : content.element}
        {[directory.guide, ...directory.manual].map((entry) => (
          <button key={entry.label} onClick={readyRoomKeyPress(entry)}>
            {entry.label}
          </button>
        ))}
        {directory.openConfiguration && (
          <button onClick={directory.openConfiguration}>本局配置</button>
        )}
        {gameOverlays}
      </div>
    </KeyGroupProvider>
  ),
}));
vi.mock('../hooks/useDecryptoRoomState', () => ({
  useDecryptoRoomState: () => ({
    state: toDecryptoTestView(state),
    viewModel: getDecryptoViewModel(state, viewerSeat),
    roomId: 'room-1234',
    revision: state.phaseRevision,
    shellModel: {
      roomCode: '1234',
      gameType: 'decrypto',
      phase: state.phase.kind,
      viewer: { userId: 'viewer', seat: viewerSeat, isHost },
      connection: { status: { kind: 'live' }, pendingDurableCount: 0 },
      commands: testKeyGroup(
        commandInFlight ? { inFlight: true, pendingKey: 'other-command' } : IDLE_KEY_GROUP_FLIGHT,
      ),
    },
    reviewOverlay: null,
    remainingSeconds: null,
    isOverdue: false,
    isHost,
    mySeat: 0,
    effectiveSeat: viewerSeat,
    controlledSeat,
    isTakeoverLoading,
    isTakeoverMissing,
    hasTakeoverError,
    retryTakeover,
    submit,
  }),
}));

function roomElement() {
  return (
    <MemoryRouter>
      <DecryptoRoomScreen
        room={{
          roomCode: '1234',
          roomId: 'room-1234',
          gameType: 'decrypto',
          hostUserId: 'host',
          createdAt: new Date(0),
        }}
        entryReason={null}
        onOpenMusicSettings={() => {}}
        onOpenRoomSettings={() => {}}
        onOpenUserSettings={() => {}}
        session={session}
        review={decryptoReview}
      />
    </MemoryRouter>
  );
}

function renderRoom() {
  return render(roomElement());
}

it('provides the lobby status and action to the room shell', () => {
  state = buildDecryptoTestLobby();
  renderRoom();
  expect(screen.getByTestId('phase-label')).toHaveTextContent('待开局');
  expect(screen.getByTestId('lobby-action')).toHaveTextContent('开始游戏 · 4');
});

it('keeps team setup modal and lets the host move teams in rotating mode', async () => {
  const user = userEvent.setup();
  const lobby = buildDecryptoTestLobby(6);
  state = startDecryptoTestGame(lobby);
  const view = renderRoom();

  expect(screen.getByRole('dialog', { name: '确认分队与出题人' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '关闭详情' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: /移到另一队/ })[0]).toBeEnabled();

  await user.keyboard('{Escape}');
  expect(screen.getByRole('dialog', { name: '确认分队与出题人' })).toBeInTheDocument();

  if (state.phase.kind !== 'teams') throw new Error('Expected team setup');
  const blueSeat = Object.entries(state.phase.assignments).find(([, team]) => team === 'blue')?.[0];
  if (blueSeat === undefined) throw new Error('Missing blue team member');
  state = driveDecryptoTestCommand(state, {
    type: 'decrypto.teams.move',
    seat: Number(blueSeat),
  });
  view.unmount();
  renderRoom();
  expect(screen.getByRole('status')).toHaveTextContent('两队人数不均，仍可继续。');
  expect(screen.getByRole('button', { name: '确认分队' })).toBeEnabled();
});

it('opens the same guide in the room without navigating', async () => {
  const user = userEvent.setup();
  state = buildDecryptoTestLobby();
  renderRoom();
  await user.click(screen.getByRole('button', { name: '玩法' }));
  expect(screen.getByRole('dialog', { name: '解码战玩法' })).toBeInTheDocument();
  expect(screen.getByText(/4–8 人分成两队/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '关闭详情' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await user.click(screen.getByRole('button', { name: '玩法' }));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('explains the minimum team size when a blocked move is tapped instead of submitting', async () => {
  const user = userEvent.setup();
  state = startDecryptoTestGame(buildDecryptoTestLobby());
  renderRoom();
  expect(screen.getByText('每队至少 2 人')).toBeVisible();
  const moveButton = screen.getAllByRole('button', { name: /移到另一队/ })[0];
  if (moveButton === undefined) throw new Error('Missing move button');
  expect(moveButton).toHaveAttribute('aria-disabled', 'true');
  await user.click(moveButton);
  expect(screen.getByRole('status')).toHaveTextContent('本队至少保留 2 人，不能再移出。');
  expect(submit).not.toHaveBeenCalled();
});

it('hands the shell’s menu the guide and the configuration while playing and after ending', async () => {
  const user = userEvent.setup();
  const lobby = buildDecryptoTestLobby();
  state = prepareDecryptoTestGame(startDecryptoTestGame(lobby));
  const view = renderRoom();
  expect(screen.getByRole('group', { name: '房间内容' })).toHaveAttribute('data-kind', 'stage');
  await user.click(screen.getByRole('button', { name: '本局配置' }));
  expect(screen.getByRole('dialog', { name: '本局配置' })).toHaveTextContent('解码战');
  await user.click(screen.getByRole('button', { name: '关闭详情' }));
  await user.click(screen.getByRole('button', { name: '玩法' }));
  expect(screen.getByRole('dialog', { name: '解码战玩法' })).toBeInTheDocument();
  state = endDecryptoTestGame(state);
  view.unmount();
  renderRoom();
  expect(screen.getByRole('button', { name: '本局配置' })).toBeInTheDocument();
});

it('selects fixed encryptors from the team dropdowns without radios in the member rows', async ({
  onTestFinished,
}) => {
  // As in Select, zag requires a non-zero layout box before moving focus in jsdom.
  const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(320);
  onTestFinished(() => width.mockRestore());
  const user = userEvent.setup();
  const lobby = buildDecryptoTestLobby();
  state = startDecryptoTestGame({ ...lobby, config: { ...lobby.config, encryptorMode: 'fixed' } });
  renderRoom();
  if (state.phase.kind !== 'teams') throw new Error('Expected team setup');
  const blueSeat = Object.entries(state.phase.assignments).find(([, team]) => team === 'blue')?.[0];
  if (blueSeat === undefined) throw new Error('Missing blue team member');
  const trigger = screen.getByTestId(TESTIDS.decryptoEncryptorSelect('blue'));
  expect(trigger).toHaveAccessibleName(/^蓝队出题人 /);
  expect(screen.getByTestId(TESTIDS.decryptoEncryptorSelect('purple'))).toBeInTheDocument();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  await user.click(trigger);
  const list = await screen.findByRole('listbox', { name: '选择蓝队出题人' });
  await waitFor(() => expect(list).toHaveFocus());
  await user.keyboard('{Home}{ArrowDown}{ArrowUp}{Enter}');
  expect(submit).toHaveBeenCalledWith(
    '选择出题人',
    { type: 'decrypto.teams.encryptor', team: 'blue', seat: Number(blueSeat) },
    { actionKey: 'encryptor:blue' },
  );
  await waitFor(() => expect(trigger).toHaveFocus());
  cleanup();
  state = {
    ...state,
    phase: {
      ...state.phase,
      encryptors: { ...state.phase.encryptors, blue: Number(blueSeat) },
    },
  };
  renderRoom();
  const selectedTrigger = screen.getByTestId(TESTIDS.decryptoEncryptorSelect('blue'));
  await user.click(selectedTrigger);
  const current = await screen.findByRole('option', { selected: true });
  expect(current).toHaveAttribute(
    'data-testid',
    TESTIDS.selectOption(TESTIDS.decryptoEncryptorSelect('blue'), blueSeat),
  );
  await user.click(current);
  await waitFor(() => expect(selectedTrigger).toHaveFocus());
  expect(submit).toHaveBeenCalledTimes(1);
});

it('allows a long player name to be expanded by touch or keyboard and never names a bot', async () => {
  const user = userEvent.setup();
  const lobby = buildDecryptoTestLobby();
  const player = lobby.roster[0];
  if (player === null || player === undefined || !('userId' in player))
    throw new Error('Expected a human host');
  const displayName = '这是一个用于查看完整显示效果的很长名字';
  state = startDecryptoTestGame({
    ...lobby,
    roster: { ...lobby.roster, 0: { ...player, profile: { ...player.profile, displayName } } },
  });
  renderRoom();
  const nameButton = screen.getByRole('button', { name: `1号 · ${displayName}，查看完整名字` });
  const fullName = screen.getByText(`1号 · ${displayName}`);
  expect(fullName).not.toBeVisible();
  await user.click(nameButton);
  expect(nameButton).toHaveAttribute('aria-expanded', 'true');
  expect(fullName).toBeVisible();
  await user.keyboard('{Enter}');
  expect(fullName).not.toBeVisible();
  expect(screen.queryByText(/机器人/)).not.toBeInTheDocument();
});

function commandAsSeat(seat: number, command: DecryptoCommand) {
  const player = state.roster[seat];
  if (player === undefined || player === null) throw new Error('Missing fixture player');
  state =
    'userId' in player
      ? driveDecryptoTestCommand(state, command, player.userId)
      : driveDecryptoTestCommand(state, command, 'host', { controlledSeat: seat });
}

it('submits the controlled encryptor’s clues and clears drafts when changing seats', async () => {
  const user = userEvent.setup();
  state = prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby(6)));
  if (state.phase.kind !== 'playing') throw new Error('Expected gameplay');
  const botEncryptor = Object.values(state.phase.game.encryptors ?? {}).find((seat) => seat > 1);
  if (botEncryptor === undefined) throw new Error('Expected a bot encryptor');
  viewerSeat = botEncryptor;
  controlledSeat = botEncryptor;
  const view = renderRoom();
  // The hero repeats the private digits visually; each field already names its number.
  expect(screen.queryByRole('group', { name: /^本轮密码：/ })).not.toBeInTheDocument();
  expect(
    [0, 1, 2].map((index) => screen.getByTestId(TESTIDS.decryptoClueNumber(index)).textContent),
  ).toEqual(state.phase.game.codes[state.phase.game.assignments[botEncryptor]!].map(String));
  expect(screen.getByTestId(TESTIDS.decryptoTaskSentence)).toHaveTextContent('按密码顺序写线索');
  expect(screen.queryByText('每个词写一条线索')).not.toBeInTheDocument();
  expect(screen.getAllByPlaceholderText('写一条线索')).toHaveLength(3);
  await user.click(screen.getByRole('button', { name: '战况' }));
  expect(screen.queryByRole('button', { name: '查看每轮记录' })).toBeNull();
  await user.click(screen.getByRole('button', { name: '关闭战况' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '两队战况' })).toBeNull());
  expect(screen.getByText('还差 3 条线索 · 提交后锁定')).toBeVisible();
  const submitClues = screen.getByRole('button', { name: '提交线索' });
  submitClues.focus();
  await user.keyboard('{Enter}');
  expect(submitClues).toHaveFocus();
  expect(submit).not.toHaveBeenCalled();
  expect(showNoticeToast).toHaveBeenCalledWith('还不能提交', '补全标出的线索');
  expect(screen.getAllByPlaceholderText('未填写')).toHaveLength(3);
  const inputs = screen.getAllByRole('textbox');
  expect(inputs[0]).toHaveAttribute('aria-invalid', 'true');
  for (const [index, input] of inputs.entries()) {
    if (index === 2) {
      expect(screen.getByText('还差 1 条线索 · 提交后锁定')).toBeVisible();
      expect(screen.getByPlaceholderText('未填写')).toBe(input);
    }
    await user.type(input, `线索${index + 1}`);
  }
  expect(screen.getByText('提交后锁定，不能再改')).toBeVisible();
  expect(inputs[0]).not.toHaveAttribute('aria-invalid');
  expect(submitClues).not.toHaveAttribute('aria-disabled');
  await user.click(submitClues);
  expect(submit).toHaveBeenCalledWith(
    '提交线索',
    {
      type: 'decrypto.clues.submit',
      gameSequence: state.gameSequence,
      round: state.phase.game.round,
      clues: ['线索1', '线索2', '线索3'],
    },
    { controlledSeat: botEncryptor, actionKey: 'clues-submit', durable: true, taskId },
  );
  const game = state.phase.game;
  const botDecoder = Object.entries(game.assignments).find(
    ([seat, team]) => Number(seat) > 1 && Number(seat) !== game.encryptors?.[team],
  );
  if (botDecoder === undefined) throw new Error('Expected a bot decoder');
  viewerSeat = Number(botDecoder[0]);
  controlledSeat = viewerSeat;
  view.rerender(roomElement());
  expect(screen.queryByDisplayValue('线索1')).not.toBeInTheDocument();
  expect(screen.queryByTestId(TESTIDS.decryptoClueNumber(0))).not.toBeInTheDocument();
});

it('keeps a half-written takeover answer while a newer revision is read, and holds the submit', async () => {
  const user = userEvent.setup();
  state = prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby(6)));
  if (state.phase.kind !== 'playing') throw new Error('Expected gameplay');
  const botEncryptor = Object.values(state.phase.game.encryptors ?? {}).find((seat) => seat > 1);
  if (botEncryptor === undefined) throw new Error('Expected a bot encryptor');
  viewerSeat = botEncryptor;
  controlledSeat = botEncryptor;
  const view = renderRoom();
  const inputs = screen.getAllByRole('textbox');
  for (const [index, input] of inputs.entries()) await user.type(input, `线索${index + 1}`);
  isTakeoverLoading = true;
  view.rerender(roomElement());
  expect(screen.getByDisplayValue('线索1')).toBeInTheDocument();
  expect(
    screen.queryByText(`正在读取 ${botEncryptor + 1} 号位的游戏信息…`),
  ).not.toBeInTheDocument();
  const submitClues = screen.getByRole('button', { name: '提交线索' });
  // Reading the taken seat holds the key (it is not this key's own command).
  expect(submitClues).toBeDisabled();
  await user.click(submitClues);
  expect(submit).not.toHaveBeenCalled();
  isTakeoverLoading = false;
  view.rerender(roomElement());
  expect(screen.getByDisplayValue('线索3')).toBeInTheDocument();
  await user.click(submitClues);
  expect(submit).toHaveBeenCalledOnce();
});

it('keeps the half-written answer under a retry line when refreshing the taken seat fails', async () => {
  const user = userEvent.setup();
  state = prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby(6)));
  if (state.phase.kind !== 'playing') throw new Error('Expected gameplay');
  const botEncryptor = Object.values(state.phase.game.encryptors ?? {}).find((seat) => seat > 1);
  if (botEncryptor === undefined) throw new Error('Expected a bot encryptor');
  viewerSeat = botEncryptor;
  controlledSeat = botEncryptor;
  const view = renderRoom();
  await user.type(screen.getAllByRole('textbox')[0]!, '线索1');
  isTakeoverLoading = true;
  hasTakeoverError = true;
  view.rerender(roomElement());
  expect(screen.getByDisplayValue('线索1')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent(
    `无法读取 ${botEncryptor + 1} 号位的最新信息，请重试。`,
  );
  expect(screen.getByRole('button', { name: '提交线索' })).toHaveAttribute('aria-disabled', 'true');
  await user.click(within(screen.getByRole('alert')).getByRole('button', { name: '重试' }));
  expect(retryTakeover).toHaveBeenCalledOnce();
  expect(screen.getByDisplayValue('线索1')).toBeInTheDocument();
});

it('shows the reading status instead of the work while a newly taken seat has no private view', () => {
  state = prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby(6)));
  if (state.phase.kind !== 'playing') throw new Error('Expected gameplay');
  const botEncryptor = Object.values(state.phase.game.encryptors ?? {}).find((seat) => seat > 1);
  if (botEncryptor === undefined) throw new Error('Expected a bot encryptor');
  viewerSeat = botEncryptor;
  controlledSeat = botEncryptor;
  isTakeoverLoading = true;
  isTakeoverMissing = true;
  renderRoom();
  expect(screen.getByText(`正在读取 ${botEncryptor + 1} 号位的游戏信息…`)).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  expect(screen.queryByTestId(TESTIDS.decryptoTaskSentence)).not.toBeInTheDocument();
  expect(screen.queryByText('密码仅你可见')).not.toBeInTheDocument();
});

function advanceReveal() {
  if (state.phase.kind !== 'playing') throw new Error('Expected reveal');
  const game = state.phase.game;
  if (game.step !== 'reveal' || game.activeTeam === null || game.revealAt === null)
    throw new Error('Expected active reveal timer');
  const decision = decryptoEngine.decide(
    state,
    {
      type: 'decrypto.reveal.advance',
      gameSequence: state.gameSequence,
      round: game.round,
      team: game.activeTeam,
      revealIndex: game.revealIndex,
      revealAt: game.revealAt,
    },
    {
      actor: { kind: 'system', effectId: 'test-reveal' },
      controlledSeat: null,
      commandId: `reveal-${game.revealIndex}`,
      nowMs: game.revealAt,
      randomSeed: 'test-reveal',
    },
  );
  if (decision.kind === 'reject') throw new Error(`Reveal rejected: ${decision.reason}`);
  state = decision.events.reduce(decryptoEngine.evolve, state);
}

it.each([false, true])(
  'reveals public results sequentially, skipping first-round interception, while takeover refresh is %s',
  (loading) => {
    state = prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby()));
    viewerSeat = 2;
    controlledSeat = 2;
    isTakeoverLoading = loading;
    for (const round of [1, 2]) {
      if (state.phase.kind !== 'playing' || state.phase.game.encryptors === null)
        throw new Error('Expected a playing round');
      const game = state.phase.game;
      for (const team of ['blue', 'purple'] as const) {
        const encryptor = game.encryptors?.[team];
        if (encryptor === undefined) throw new Error('Missing encryptor');
        commandAsSeat(encryptor, {
          type: 'decrypto.clues.submit',
          gameSequence: state.gameSequence,
          round: game.round,
          clues: ['甲', '乙', '丙'],
        });
      }
      for (const team of ['blue', 'purple'] as const) {
        const decoder = Object.entries(game.assignments).find(
          ([seat, assignedTeam]) =>
            assignedTeam === team && Number(seat) !== game.encryptors?.[team],
        );
        if (decoder === undefined) throw new Error('Missing decoder');
        commandAsSeat(Number(decoder[0]), {
          type: 'decrypto.guess.submit',
          kind: 'decode',
          gameSequence: state.gameSequence,
          round: game.round,
          guess: game.codes[team],
        });
        if (round > 1)
          commandAsSeat(Number(decoder[0]), {
            type: 'decrypto.guess.submit',
            kind: 'intercept',
            gameSequence: state.gameSequence,
            round: game.round,
            guess: game.codes[team === 'blue' ? 'purple' : 'blue'],
          });
      }
      const view = renderRoom();
      const answer = (kind: 'intercept' | 'decode' | 'code') =>
        screen.queryByTestId(TESTIDS.decryptoRevealedAnswer('blue', kind));
      expect(answer('code')).not.toBeInTheDocument();
      if (round > 1) {
        expect(answer('intercept')).toBeVisible();
        expect(answer('decode')).not.toBeInTheDocument();
        advanceReveal();
        view.rerender(roomElement());
      } else {
        expect(answer('intercept')).not.toBeInTheDocument();
      }
      expect(answer('decode')).toBeVisible();
      expect(answer('code')).not.toBeInTheDocument();
      advanceReveal();
      view.rerender(roomElement());
      expect(answer('code')).toHaveAccessibleName(`正确密码：${game.codes.blue.join('、')}`);
      expect(
        screen.getByText('解对', { selector: '[data-team="blue"] .decrypto-mark' }),
      ).toBeVisible();
      view.unmount();
      while (state.phase.kind === 'playing' && state.phase.game.step === 'reveal') advanceReveal();
      if (round === 1)
        state = driveDecryptoTestCommand(state, {
          type: 'decrypto.reveal.continue',
          gameSequence: state.gameSequence,
        });
    }
  },
);

function submitBothClues() {
  if (state.phase.kind !== 'playing' || state.phase.game.encryptors === null)
    throw new Error('Expected gameplay');
  for (const team of ['blue', 'purple'] as const) {
    const encryptor = state.phase.game.encryptors[team];
    commandAsSeat(encryptor, {
      type: 'decrypto.clues.submit',
      gameSequence: state.gameSequence,
      round: state.phase.game.round,
      clues: [`${team}甲`, `${team}乙`, `${team}丙`],
    });
  }
}

it('fills the clue cells from the number keys, explains a used key and submits the decoder seat', async () => {
  const user = userEvent.setup();
  state = prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby(6)));
  submitBothClues();
  if (state.phase.kind !== 'playing' || state.phase.game.encryptors === null)
    throw new Error('Expected gameplay');
  const game = state.phase.game;
  const botDecoder = Object.entries(game.assignments).find(
    ([seat, team]) => Number(seat) > 1 && Number(seat) !== game.encryptors?.[team],
  );
  if (botDecoder === undefined) throw new Error('Expected a bot decoder');
  viewerSeat = Number(botDecoder[0]);
  controlledSeat = viewerSeat;
  renderRoom();
  const key = (number: number) => screen.getByTestId(TESTIDS.decryptoNumberOption(number));
  const cell = (index: number) => screen.getByTestId(TESTIDS.decryptoGuessDigit('decode', index));
  expect(cell(0)).toHaveAttribute('aria-current', 'true');
  await user.click(key(1));
  expect(cell(0)).toHaveTextContent('1');
  expect(cell(1)).toHaveFocus();
  expect(cell(1)).toHaveAttribute('aria-current', 'true');
  expect(cell(0)).not.toHaveAttribute('aria-current');
  expect(key(1)).toHaveAttribute('aria-disabled', 'true');
  await user.click(key(1));
  expect(showNoticeToast).toHaveBeenCalledWith(
    '这个号码已用过',
    '1 号已用于第 1 条；点那一格可清空重选',
  );
  expect(cell(1)).toHaveTextContent('?');
  await user.click(screen.getByRole('button', { name: '提交解码' }));
  expect(submit).not.toHaveBeenCalled();
  await user.click(key(2));
  await user.click(key(3));
  await user.click(cell(0));
  expect(cell(0)).toHaveTextContent('?');
  expect(key(1)).not.toHaveAttribute('aria-disabled');
  await user.click(key(4));
  await user.click(screen.getByRole('button', { name: '提交解码' }));
  expect(submit).toHaveBeenCalledWith(
    '提交解码',
    {
      type: 'decrypto.guess.submit',
      gameSequence: state.gameSequence,
      round: game.round,
      kind: 'decode',
      guess: [4, 2, 3],
    },
    { controlledSeat, actionKey: 'guess:decode', durable: true, taskId },
  );
});

it('keeps the continue key with the host while the host answers for another seat', () => {
  state = buildDecryptoRoundCompleteTestGame(buildDecryptoTestLobby());
  viewerSeat = 2;
  controlledSeat = 2;
  const view = renderRoom();
  expect(screen.getByTestId(TESTIDS.decryptoContinue)).toHaveTextContent('进入第 2 轮');
  expect(screen.getByTestId(TESTIDS.decryptoStage)).not.toHaveTextContent('等房主进入');
  expect(screen.getByTestId(TESTIDS.decryptoStage)).not.toHaveTextContent('你是房主');
  view.unmount();

  isHost = false;
  viewerSeat = 1;
  controlledSeat = null;
  renderRoom();
  expect(screen.queryByTestId(TESTIDS.decryptoContinue)).not.toBeInTheDocument();
  expect(screen.getByTestId(TESTIDS.decryptoStage)).toHaveTextContent('等房主进入第 2 轮');
});

it('keeps the host’s continue key usable while a takeover read is slow or has failed', async () => {
  const user = userEvent.setup();
  state = buildDecryptoRoundCompleteTestGame(buildDecryptoTestLobby());
  viewerSeat = 2;
  controlledSeat = 2;
  isTakeoverLoading = true;
  isTakeoverMissing = true;
  hasTakeoverError = true;
  renderRoom();
  const continueKey = screen.getByTestId(TESTIDS.decryptoContinue);
  expect(continueKey).not.toHaveAttribute('aria-disabled');
  await user.click(continueKey);
  expect(submit).toHaveBeenCalledWith(
    '进入下一轮',
    { type: 'decrypto.reveal.continue', gameSequence: state.gameSequence },
    { actionKey: 'round-continue', taskId },
  );
});

it('keeps the host’s judge key usable while a takeover read is slow or has failed', async () => {
  const user = userEvent.setup();
  state = buildDecryptoTiebreakTestGame(buildDecryptoTestLobby());
  viewerSeat = 2;
  controlledSeat = 2;
  isTakeoverLoading = true;
  isTakeoverMissing = true;
  hasTakeoverError = true;
  renderRoom();
  const judgeKey = screen.getByTestId(TESTIDS.decryptoSubmitJudgement);
  expect(judgeKey).not.toHaveAttribute('aria-disabled');
  await user.click(judgeKey);
  expect(submit).toHaveBeenCalledWith(
    '提交加赛判定',
    { type: 'decrypto.tiebreak.judge', team: 'blue', correct: [false, false, false, false] },
    { actionKey: 'tiebreak-judge:blue', taskId },
  );
});

it('lets every viewer follow the tiebreak judging while only the host marks answers', async () => {
  const user = userEvent.setup();
  state = buildDecryptoTiebreakTestGame(buildDecryptoTestLobby());
  if (state.phase.kind !== 'playing') throw new Error('Expected judging');
  const game = state.phase.game;
  isHost = false;
  viewerSeat = 1;
  const view = renderRoom();
  const publicBoard = screen.getByTestId(TESTIDS.decryptoPublicJudgement);
  await user.click(within(publicBoard).getByText('查看紫队答案'));
  for (const word of [...(game.keywords?.blue ?? []), ...(game.keywords?.purple ?? [])])
    expect(publicBoard).toHaveTextContent(`正确词：${word}`);
  expect(within(publicBoard).getAllByText('待判')).toHaveLength(8);
  expect(screen.queryByTestId(TESTIDS.decryptoSubmitJudgement)).not.toBeInTheDocument();
  view.unmount();

  isHost = true;
  viewerSeat = 0;
  renderRoom();
  const first = screen.getByTestId(TESTIDS.decryptoJudgement(0));
  expect(first).toHaveAttribute('aria-pressed', 'false');
  await user.click(first);
  expect(first).toHaveAttribute('aria-pressed', 'true');
  await user.click(screen.getByRole('button', { name: '完成第 1 步（判对 1 个）' }));
  expect(submit).toHaveBeenCalledWith(
    '提交加赛判定',
    { type: 'decrypto.tiebreak.judge', team: 'blue', correct: [true, false, false, false] },
    { actionKey: 'tiebreak-judge:blue', taskId },
  );
});

it('freezes the tiebreak judgement marks while a room command runs', () => {
  state = buildDecryptoTiebreakTestGame(buildDecryptoTestLobby());
  commandInFlight = true;
  renderRoom();
  expect(screen.getByRole('group', { name: '加赛判定' })).toBeDisabled();
  expect(screen.getByTestId(TESTIDS.decryptoJudgement(0))).toBeDisabled();
});

it('freezes the decoder’s cells and number keys while a room command runs', () => {
  state = prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby(6)));
  submitBothClues();
  if (state.phase.kind !== 'playing' || state.phase.game.encryptors === null)
    throw new Error('Expected gameplay');
  const game = state.phase.game;
  const botDecoder = Object.entries(game.assignments).find(
    ([seat, team]) => Number(seat) > 1 && Number(seat) !== game.encryptors?.[team],
  );
  if (botDecoder === undefined) throw new Error('Expected a bot decoder');
  viewerSeat = Number(botDecoder[0]);
  controlledSeat = viewerSeat;
  commandInFlight = true;
  renderRoom();
  // One group for the slots and one per number key on the board, all frozen together.
  const draftGroups = screen.getAllByRole('group', { name: '本轮猜号' });
  expect(draftGroups).toHaveLength(5);
  for (const group of draftGroups) expect(group).toBeDisabled();
  // Round 1: nobody has past clues yet, so the board offers no drawer key.
  expect(screen.queryByRole('button', { name: /两队每轮/ })).not.toBeInTheDocument();
  expect(screen.getByTestId(TESTIDS.decryptoGuessDigit('decode', 0))).toBeDisabled();
  expect(screen.getByTestId(TESTIDS.decryptoNumberOption(1))).toBeDisabled();
});

it('says who won and how on the ended screen, with both teams’ words', () => {
  state = endDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby()));
  renderRoom();
  expect(screen.getByTestId(TESTIDS.decryptoOutcome)).toHaveTextContent('蓝队加赛获胜');
  expect(screen.getByText('常规阶段打平')).toBeVisible();
  const scores = within(screen.getByRole('list', { name: '比分' }));
  expect(scores.getByText('加赛猜对 2/4')).toBeVisible();
  expect(scores.getByText('加赛猜对 1/4')).toBeVisible();
  expect(
    screen.queryByRole('heading', { name: '两队关键词（结束后公开）' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '两队关键词' })).toBeVisible();
  for (const [team, words] of [
    ['blue', ['苹果', '桥梁', '火山', '钢琴']],
    ['purple', ['月亮', '雨伞', '沙漠', '冰箱']],
  ] as const) {
    const grid = screen.getByRole('list', { name: `${team === 'blue' ? '蓝队' : '紫队'}关键词` });
    expect(within(grid).getAllByRole('listitem')).toHaveLength(4);
    for (const [index, word] of words.entries())
      expect(within(grid).getByTestId(TESTIDS.decryptoEndedKeyword(team, index))).toHaveTextContent(
        word,
      );
  }
  expect(screen.getByRole('list', { name: '比分' })).toBeVisible();
  expect(screen.queryByRole('list', { name: '本轮步骤' })).not.toBeInTheDocument();
});

function playingGame(from: DecryptoState) {
  if (from.phase.kind !== 'playing') throw new Error('Expected a playing game');
  return from.phase.game;
}

describe('past-clue record board', () => {
  const WORDS = {
    blue: ['苹果', '桥梁', '火山', '钢琴'],
    purple: ['月亮', '雨伞', '沙漠', '冰箱'],
  } as const;

  function stageBody(): Element {
    const body = screen.getByTestId(TESTIDS.decryptoStage).querySelector('.decrypto-stage-body');
    if (body === null) throw new Error('Missing stage body');
    return body;
  }

  function column(board: HTMLElement, number: number): Element {
    const found = board.children[number - 1];
    if (found === undefined) throw new Error(`Missing column ${number}`);
    return found;
  }

  /** The elements an element's aria-describedby points at. */
  function describedBy(element: HTMLElement): HTMLElement[] {
    return (element.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .filter((id) => id !== '')
      .map((id) => {
        const target = document.getElementById(id);
        if (target === null) throw new Error(`Dangling aria-describedby ${id}`);
        return target;
      });
  }

  /** Board and head row are direct children of the stage body, outside every fieldset. */
  function expectBoardOutsideFieldsets(board: HTMLElement) {
    expect(board.parentElement).toBe(stageBody());
    expect(board.closest('fieldset')).toBeNull();
    const headRow = stageBody().querySelector(':scope > .decrypto-note-head-row');
    expect(headRow).not.toBeNull();
    expect(headRow?.closest('fieldset')).toBeNull();
    expect(stageBody()).not.toHaveAttribute('data-scroll');
  }

  function roundTwo() {
    return buildDecryptoSecondRoundTestGame(buildDecryptoTestLobby());
  }

  it('heads the clue screen with our board: idle numbers outside the code, fields described by their column', () => {
    state = roundTwo();
    const game = playingGame(state);
    viewerSeat = decryptoTestSeat(state, 'blue', 'encryptor');
    renderRoom();
    const board = screen.getByRole('region', { name: '蓝队以往线索' });
    expect(board).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('heading', { level: 2, name: '蓝队以往线索' })).toBeVisible();
    expectBoardOutsideFieldsets(board);
    const [roundOne] = game.history.blue;
    if (roundOne === undefined) throw new Error('Expected round 1 history');
    for (const number of [1, 2, 3, 4]) {
      expect(column(board, number).hasAttribute('data-idle')).toBe(
        !game.codes.blue.includes(number),
      );
      const clueIndex = roundOne.code.indexOf(number);
      if (clueIndex >= 0)
        expect(within(board).getByRole('list', { name: `${number} 号以往线索` })).toHaveTextContent(
          roundOne.clues[clueIndex]!,
        );
      else expect(within(board).getByText(`${number} 号暂无以往线索`)).toBeInTheDocument();
    }
    for (const [index, number] of game.codes.blue.entries()) {
      const field = screen.getByRole('textbox', { name: `${number} 号 ${WORDS.blue[number - 1]}` });
      expect(field).toBe(screen.getByTestId(TESTIDS.decryptoClueInput(index)));
      const [target] = describedBy(field);
      expect(target?.closest('.decrypto-note-column')).toBe(column(board, number));
    }
    expect(screen.getByRole('button', { name: /两队每轮/ })).toBeVisible();
  });

  it('puts the number keys on our board’s column heads while decoding', async () => {
    const user = userEvent.setup();
    state = submitDecryptoTestClues(roundTwo());
    viewerSeat = decryptoTestSeat(state, 'blue', 'decoder');
    renderRoom();
    const board = screen.getByRole('region', { name: '蓝队以往线索' });
    expectBoardOutsideFieldsets(board);
    for (const number of [1, 2, 3, 4]) {
      const key = screen.getByTestId(TESTIDS.decryptoNumberOption(number));
      expect(key).toHaveAccessibleName(`${number} 号 ${WORDS.blue[number - 1]}`);
      expect(key.closest('.decrypto-note-column')).toBe(column(board, number));
      expect(key.closest('fieldset')?.querySelector('legend')).toHaveTextContent('本轮猜号');
      expect(describedBy(key).map((target) => target.closest('.decrypto-note-column'))).toEqual([
        column(board, number),
      ]);
    }
    await user.click(screen.getByTestId(TESTIDS.decryptoNumberOption(2)));
    expect(
      describedBy(screen.getByTestId(TESTIDS.decryptoNumberOption(2))).map(
        (target) => target.textContent,
      )[0],
    ).toBe('已用于第 1 条');
  });

  it('freezes the board’s keys with the slots while a command runs, but not the drawer key', () => {
    state = submitDecryptoTestClues(roundTwo());
    viewerSeat = decryptoTestSeat(state, 'blue', 'decoder');
    commandInFlight = true;
    renderRoom();
    const groups = screen.getAllByRole('group', { name: '本轮猜号' });
    expect(groups).toHaveLength(5);
    for (const group of groups) expect(group).toBeDisabled();
    expect(screen.getByRole('button', { name: /两队每轮/ })).toBeEnabled();
  });

  it('opens only revealed rounds from the battle sheet without losing the clue draft', async () => {
    const user = userEvent.setup();
    state = roundTwo();
    viewerSeat = decryptoTestSeat(state, 'blue', 'encryptor');
    renderRoom();
    const input = screen.getByTestId(TESTIDS.decryptoClueInput(0));
    await user.type(input, '夜晚');
    await user.click(screen.getByRole('button', { name: '战况' }));
    const sheet = screen.getByRole('dialog', { name: '两队战况' });
    expect(within(sheet).getByRole('group', { name: /蓝队（我方）.*误解 1\/2/ })).toBeVisible();
    await user.click(within(sheet).getByRole('button', { name: '查看每轮记录' }));
    const records = await screen.findByRole('dialog', { name: '以往线索' });
    expect(within(records).getByRole('list', { name: '蓝队每轮' })).toHaveTextContent('第 1 轮');
    await user.click(within(records).getByRole('button', { name: '关闭以往线索' }));
    expect(input).toHaveValue('夜晚');
  });

  it('opens the drawer on our own face, which adds only the rounds; the other face adds its board', async () => {
    const user = userEvent.setup();
    state = submitDecryptoTestClues(roundTwo());
    viewerSeat = decryptoTestSeat(state, 'blue', 'decoder');
    renderRoom();
    await user.click(screen.getByRole('button', { name: /两队每轮/ }));
    const drawer = screen.getByRole('dialog', { name: '以往线索' });
    expect(within(drawer).getByRole('tab', { name: '蓝队 · 我方' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const ownPanel = within(drawer).getByRole('tabpanel', { name: '蓝队 · 我方' });
    expect(within(ownPanel).queryByRole('group', { name: '蓝队以往线索' })).not.toBeInTheDocument();
    const rows = within(within(ownPanel).getByRole('list', { name: '蓝队每轮' })).getAllByRole(
      'listitem',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('第 1 轮');
    expect(rows[0]).toHaveTextContent('误解');
    // Round 1 has no interception half.
    expect(rows[0]).not.toHaveTextContent('拦截');
    await user.click(within(drawer).getByRole('tab', { name: '紫队' }));
    // The panel that closes leaves through the tabs' exit presence, so both panels exist
    // for a moment; name the panel and wait until the closed one has left.
    const otherPanel = within(drawer).getByRole('tabpanel', { name: '紫队' });
    await waitFor(() => expect(within(drawer).getAllByRole('tabpanel')).toEqual([otherPanel]));
    const otherBoard = within(otherPanel).getByRole('group', { name: '紫队以往线索' });
    expect(otherBoard).not.toHaveAttribute('tabindex');
    const rounds = within(otherPanel).getByRole('list', { name: '紫队每轮' });
    expect(
      otherBoard.compareDocumentPosition(rounds) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('reads the opponent’s board with number-only keys while intercepting', async () => {
    const user = userEvent.setup();
    let next = submitDecryptoTestClues(roundTwo());
    const decoder = decryptoTestSeat(next, 'blue', 'decoder');
    const code = playingGame(next).codes.blue;
    next = submitDecryptoTestAsSeat(next, decoder, {
      type: 'decrypto.guess.submit',
      kind: 'decode',
      gameSequence: next.gameSequence,
      round: playingGame(next).round,
      guess: [code[0], code[1], code[2]],
    });
    state = next;
    viewerSeat = decoder;
    renderRoom();
    const board = screen.getByRole('region', { name: '紫队以往线索' });
    expectBoardOutsideFieldsets(board);
    for (const number of [1, 2, 3, 4]) {
      const key = screen.getByTestId(TESTIDS.decryptoNumberOption(number));
      expect(key).toHaveAccessibleName(`${number} 号`);
      expect(key.closest('.decrypto-note-column')).toBe(column(board, number));
    }
    expect(screen.getByRole('heading', { level: 2, name: '紫队以往线索' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: /两队每轮/ }));
    expect(
      within(screen.getByRole('dialog', { name: '以往线索' })).getByRole('tab', { name: '紫队' }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('shows round 1 as one row of heads: a group with no lists, no drawer and no column references', () => {
    state = submitDecryptoTestClues(
      prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby())),
    );
    viewerSeat = decryptoTestSeat(state, 'blue', 'decoder');
    renderRoom();
    const board = screen.getByRole('group', { name: '蓝队以往线索' });
    expect(board).not.toHaveAttribute('tabindex');
    expect(board).not.toHaveClass('block-scroller');
    expect(within(board).queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /两队每轮/ })).not.toBeInTheDocument();
    for (const number of [1, 2, 3, 4])
      expect(screen.getByTestId(TESTIDS.decryptoNumberOption(number))).not.toHaveAttribute(
        'aria-describedby',
      );
    expectBoardOutsideFieldsets(board);
  });

  it('labels our words on the waiting board’s column heads', () => {
    state = roundTwo();
    viewerSeat = decryptoTestSeat(state, 'blue', 'decoder');
    renderRoom();
    const board = screen.getByRole('region', { name: '蓝队以往线索' });
    expectBoardOutsideFieldsets(board);
    for (const [index, word] of WORDS.blue.entries())
      expect(within(board).getByTestId(TESTIDS.decryptoKeyword(index))).toHaveTextContent(word);
  });

  it('lets a spectator switch boards, and keeps the pick across steps', async () => {
    const user = userEvent.setup();
    state = roundTwo();
    viewerSeat = null;
    const view = renderRoom();
    const choice = screen.getByRole('radiogroup', { name: '以往线索' });
    expect(within(choice).getAllByRole('radio')).toHaveLength(2);
    expect(within(choice).getByRole('radio', { name: '蓝队' })).toBeChecked();
    const blueBoard = screen.getByRole('region', { name: '蓝队以往线索' });
    expect(blueBoard.parentElement).toBe(stageBody());
    expect(within(blueBoard).queryByTestId(TESTIDS.decryptoKeyword(0))).not.toBeInTheDocument();
    await user.click(within(choice).getByRole('radio', { name: '紫队' }));
    expect(screen.getByRole('region', { name: '紫队以往线索' })).toHaveTextContent('purple线索');
    state = submitDecryptoTestClues(state);
    view.rerender(roomElement());
    expect(screen.getByRole('radio', { name: '紫队' })).toBeChecked();
    expect(screen.getByRole('region', { name: '紫队以往线索' })).toBeVisible();
    expect(screen.getByRole('button', { name: /每轮/ })).toBeVisible();
  });

  it('gives a round-1 spectator the switch but no rounds key', () => {
    state = prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby()));
    viewerSeat = null;
    renderRoom();
    expect(screen.getByRole('radiogroup', { name: '以往线索' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /每轮/ })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: '蓝队以往线索' }).parentElement).toBe(stageBody());
  });

  it('keeps the HUD mounted while the step changes under it', async () => {
    const user = userEvent.setup();
    state = roundTwo();
    viewerSeat = decryptoTestSeat(state, 'blue', 'decoder');
    const view = renderRoom();
    const hud = screen.getByTestId('stage-hud');
    await user.click(within(hud).getByRole('button', { name: '名单' }));
    state = submitDecryptoTestClues(state);
    view.rerender(roomElement());
    expect(screen.getByTestId(TESTIDS.decryptoNumberOption(1))).toBeVisible();
    expect(screen.getByTestId('stage-hud')).toBe(hud);
    expect(within(hud).getByRole('button', { name: '名单' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  describe('keyboard state', () => {
    beforeEach(() => {
      const viewport = window.visualViewport;
      if (viewport === null) throw new Error('test setup provides a visual viewport');
      // The visual viewport ends 300px above the frame, as an open keyboard does.
      vi.spyOn(viewport, 'height', 'get').mockReturnValue(500);
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
        DOMRect.fromRect({ x: 0, y: 0, width: 390, height: 800 }),
      );
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    function expectKeyboardSlots() {
      const stage = screen.getByTestId(TESTIDS.decryptoStage);
      const header = stage.querySelector('.decrypto-stage-header');
      expect(header).toHaveAttribute('data-keyboard');
      expect(header?.querySelector('.decrypto-steps')).not.toBeNull();
      expect(header?.querySelector('.decrypto-task-head')).not.toBeNull();
      expect(stage.querySelector('.decrypto-stage-body')).toHaveAttribute('data-keyboard');
      expect(stage.querySelector('.decrypto-footer')).toHaveAttribute('data-keyboard');
    }

    /** Card items in order, the strip, and the switcher: the keyboard layout's body children. */
    function keyboardParts() {
      const body = stageBody();
      const cards = body.querySelector(':scope > .decrypto-clue-cards');
      const strip = body.querySelector(':scope > .decrypto-past-clue-strip');
      const switcher = body.querySelector(':scope > .decrypto-clue-switcher');
      if (cards === null || strip === null || switcher === null)
        throw new Error('Missing a keyboard part');
      expect(cards.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(
        strip.compareDocumentPosition(switcher) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      return { items: [...cards.children], strip, switcher };
    }

    it('draws only the card being written, its past clues and a switcher to the others', async () => {
      const user = userEvent.setup();
      state = roundTwo();
      const game = playingGame(state);
      viewerSeat = decryptoTestSeat(state, 'blue', 'encryptor');
      renderRoom();
      const fields = [0, 1, 2].map((index) => screen.getByTestId(TESTIDS.decryptoClueInput(index)));
      act(() => fields[0]?.focus());
      expectKeyboardSlots();
      let parts = keyboardParts();
      expect(parts.items.map((item) => item.className)).toEqual([
        '',
        'visually-hidden',
        'visually-hidden',
      ]);
      expect(parts.items[0]?.querySelector('label')).toHaveClass('decrypto-clue-card');
      for (const [index, item] of parts.items.entries())
        expect(item.querySelector('input')).toBe(fields[index]);
      const pastFor = (number: number) => {
        const [roundOne] = game.history.blue;
        if (roundOne === undefined) throw new Error('Expected round 1 history');
        const at = roundOne.code.indexOf(number);
        return at >= 0 ? roundOne.clues[at]! : '暂无';
      };
      const code = game.codes.blue;
      expect(parts.strip).toHaveTextContent(pastFor(code[0]));
      expect(parts.switcher).toHaveAttribute('aria-hidden', 'true');
      expect(
        [...parts.switcher.querySelectorAll('.decrypto-clue-switch-text')].map(
          (text) => text.textContent,
        ),
      ).toEqual([`${WORDS.blue[code[1] - 1]} · 未写`, `${WORDS.blue[code[2] - 1]} · 未写`]);
      // A switch moves focus to that card without the keyboard closing.
      const switches = parts.switcher.querySelectorAll('.field-shortcut');
      await user.click(switches[0]!);
      expect(fields[1]).toHaveFocus();
      expectKeyboardSlots();
      parts = keyboardParts();
      expect(parts.items.map((item) => item.className)).toEqual([
        'visually-hidden',
        '',
        'visually-hidden',
      ]);
      expect(parts.strip).toHaveTextContent(pastFor(code[1]));
      // Enter moves on; an IME's composing Enter does not; the last Enter only closes the keyboard.
      fireEvent.keyDown(fields[1]!, { key: 'Enter', keyCode: 229 });
      expect(fields[1]).toHaveFocus();
      fireEvent.keyDown(fields[1]!, { key: 'Enter', isComposing: true });
      expect(fields[1]).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(fields[2]).toHaveFocus();
      expectKeyboardSlots();
      await user.keyboard('{Enter}');
      expect(fields[2]).not.toHaveFocus();
    });

    it('lays the tiebreak out the same way, about the other team’s words', async () => {
      const user = userEvent.setup();
      state = buildDecryptoTiebreakSubmitTestGame(buildDecryptoTestLobby());
      viewerSeat = decryptoTestSeat(state, 'blue', 'decoder');
      renderRoom();
      const fields = [0, 1, 2, 3].map((index) =>
        screen.getByTestId(TESTIDS.decryptoTiebreakInput(index)),
      );
      const board = screen.getByTestId(TESTIDS.decryptoNoteBoard('purple'));
      expectBoardOutsideFieldsets(board);
      for (const [index, field] of fields.entries()) {
        expect(field).toHaveAccessibleName(`紫队 ${index + 1} 号词`);
        expect(
          field.closest('.decrypto-clue-card')?.querySelector('.decrypto-num-tile'),
        ).toHaveAttribute('data-team', 'purple');
        const [target] = describedBy(field);
        expect(target?.closest('.decrypto-note-column')).toBe(column(board, index + 1));
      }
      act(() => fields[0]?.focus());
      const parts = keyboardParts();
      expect(parts.items).toHaveLength(4);
      const texts = [...parts.switcher.querySelectorAll('.decrypto-clue-switch-text')].map(
        (text) => text.textContent,
      );
      expect(texts).toEqual(['未写', '未写', '未写']);
      await user.type(fields[0]!, '月');
      await user.keyboard('{Enter}');
      expect(fields[1]).toHaveFocus();
      expect(
        [...keyboardParts().switcher.querySelectorAll('.decrypto-clue-switch-text')].map(
          (text) => text.textContent,
        ),
      ).toEqual(['月', '未写', '未写']);
    });
  });
});

describe('round result', () => {
  it('waits on a card not yet revealed without failing, and marks the decode line’s missed digits', () => {
    state = submitDecryptoTestGuesses(
      submitDecryptoTestClues(
        prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby())),
      ),
    );
    renderRoom();
    const purple = screen.getByRole('heading', { name: '紫队' }).closest('article');
    if (purple === null) throw new Error('Missing purple result');
    expect(purple).toHaveAttribute('data-dim');
    expect(within(purple).getByRole('group', { name: '紫队解码：待揭晓' })).toHaveAttribute(
      'data-pending',
    );
    expect(within(purple).getByRole('group', { name: '正确密码：待揭晓' })).toBeVisible();
    // Reveal blue's code: its decode (wrong in the first digit) is marked, the code line is not.
    while (
      state.phase.kind === 'playing' &&
      state.phase.game.step === 'reveal' &&
      screen.queryByTestId(TESTIDS.decryptoRevealedAnswer('blue', 'code')) === null
    ) {
      state = advanceDecryptoTestReveal(state);
      cleanup();
      renderRoom();
    }
    const decode = screen.getByTestId(TESTIDS.decryptoRevealedAnswer('blue', 'decode'));
    expect(decode).toHaveAccessibleName(/^蓝队解码：\d错、\d、\d$/);
    expect([...decode.children].map((digit) => digit.hasAttribute('data-wrong'))).toEqual([
      true,
      false,
      false,
    ]);
    const code = screen.getByTestId(TESTIDS.decryptoRevealedAnswer('blue', 'code'));
    expect(code.querySelector('[data-wrong]')).toBeNull();
  });

  it('marks interception mistakes only after the round 2 code is public', () => {
    state = submitDecryptoTestGuesses(
      submitDecryptoTestClues(buildDecryptoSecondRoundTestGame(buildDecryptoTestLobby())),
    );
    renderRoom();
    const intercept = screen.getByTestId(TESTIDS.decryptoRevealedAnswer('blue', 'intercept'));
    expect(intercept.querySelector('[data-wrong]')).toBeNull();
    expect(intercept).not.toHaveAccessibleName(/错/);
    while (
      state.phase.kind === 'playing' &&
      state.phase.game.step === 'reveal' &&
      !screen.queryByTestId(TESTIDS.decryptoRevealedAnswer('blue', 'code'))
    ) {
      state = advanceDecryptoTestReveal(state);
      cleanup();
      renderRoom();
    }
    const game = playingGame(state);
    const guess = game.intercepted.purple;
    if (!guess) throw new Error('Missing purple interception');
    const revealed = screen.getByTestId(TESTIDS.decryptoRevealedAnswer('blue', 'intercept'));
    expect([...revealed.children].map((digit) => digit.hasAttribute('data-wrong'))).toEqual(
      guess.map((digit, index) => digit !== game.codes.blue[index]),
    );
  });

  it('fails fast when a revealed code has no decode, naming round, team and reveal index', () => {
    let next = buildDecryptoRoundCompleteTestGame(buildDecryptoTestLobby());
    if (next.phase.kind !== 'playing') throw new Error('Expected a playing game');
    next = {
      ...next,
      phase: {
        ...next.phase,
        game: { ...next.phase.game, decoded: { ...next.phase.game.decoded, blue: null } },
      },
    };
    state = next;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderRoom()).toThrow(
      /blue code revealed without its decode \(round 1, revealIndex \d+\)/,
    );
    vi.restoreAllMocks();
  });
});

describe('ended screen', () => {
  it('tints the winner’s card, and no card on a shared win', () => {
    state = endDecryptoTestGame(
      prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby())),
    );
    const view = renderRoom();
    expect(
      screen.getByTestId(TESTIDS.decryptoOutcome).closest('.decrypto-ended-card'),
    ).toHaveAttribute('data-tint', 'blue');
    view.unmount();
    state = endDecryptoTestGame(
      prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby())),
      {
        blue: [true, false, false, false],
        purple: [false, true, false, false],
      },
    );
    renderRoom();
    expect(screen.getByTestId(TESTIDS.decryptoOutcome)).toHaveTextContent(/^双方共同获胜$/);
    expect(screen.getByText('常规阶段和加赛均打平')).toBeVisible();
    expect(
      screen.getByTestId(TESTIDS.decryptoOutcome).closest('.decrypto-ended-card'),
    ).not.toHaveAttribute('data-tint');
  });
});
