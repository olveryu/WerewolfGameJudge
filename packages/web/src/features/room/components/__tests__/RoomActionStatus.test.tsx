import { render, screen, within } from '@testing-library/react';

import type { RoomBoardStatusModel } from '@/features/room/model/RoomBoardStatus';
import type { RoomPlayerActionModel } from '@/features/room/model/RoomPlayerActions';
import { wholeText } from '@/test-utils/wholeText';
import { TESTIDS } from '@/testids';

import { RoomActionStatus, RoomBoardHeader } from '../RoomActionStatus';

const EMPTY_ACTIONS: RoomPlayerActionModel = {
  message: null,
  progress: null,
  actions: [],
  group: null,
};

const SHELL_BOARD = {
  phaseLabel: '第1轮',
  lobbyTitle: null,
  lobbyDetail: null,
  icon: null,
  gameStatus: null,
  notices: [],
};

it('keeps the current lunar step accessible when narration replaces the action prompt', () => {
  render(
    <RoomActionStatus
      board={{ ...SHELL_BOARD, scene: { light: 'night', landscape: '/forest.webp' } }}
      isAudioPlaying
      model={{
        ...EMPTY_ACTIONS,
        message: '请选择目标',
        progress: { current: 2, total: 4, label: '女巫' },
      }}
    />,
  );
  const progress = screen.getByRole('progressbar', { name: '女巫' });
  expect(progress).toHaveAttribute('value', '2');
  expect(progress).toHaveAttribute('max', '4');
  expect(progress).toHaveAttribute('aria-valuetext', '第 2 步，共 4 步');
  expect(screen.getByTestId(TESTIDS.roomProgressIndicator)).toHaveTextContent('2 / 4 步');
  expect(screen.queryByText('请选择目标')).toBeNull();
  expect(screen.getByTestId(TESTIDS.audioWaitingMessage)).toBeVisible();
});

it('hides the only step without hiding a zero ballot count', () => {
  render(
    <RoomActionStatus
      board={{
        ...SHELL_BOARD,
        scene: { light: 'night', landscape: '/forest.webp' },
        gameStatus: {
          ...GAME_STATUS,
          pendingSeats: null,
          progress: { label: '已投', current: 0, total: 3, unit: '票' },
        },
      }}
      isAudioPlaying={false}
      model={{ ...EMPTY_ACTIONS, progress: { current: 1, total: 1, label: '狼人' } }}
    />,
  );
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.queryByTestId(TESTIDS.roomProgressIndicator)).toBeNull();
  expect(screen.getByTestId(TESTIDS.actionMessage)).toHaveTextContent('已投 0 / 3 票');
});

const GAME_STATUS: RoomBoardStatusModel = {
  context: '任务二 · 投票中',
  message: null,
  progress: '已投 1/5',
  pendingSeats: { seats: [1, 2], kind: 'vote', eligibleCount: 5, testId: 'pending' },
  icon: null,
  tracks: [
    {
      key: 'quests',
      layout: 'cells',
      settlement: 'outcome',
      heading: '任务轨道',
      accessibleLabel: '任务轨道',
      cells: [
        {
          key: '1',
          state: 'current',
          value: '2',
          caption: null,
          accessibleLabel: '任务1，2人，进行中',
          detail: null,
        },
      ],
    },
  ],
  footnote: '任务一 · 成功',
  testId: 'game-status',
  footnoteTestId: 'footnote',
};

it('shows one personal viewing line without inferring confirmation from a button', () => {
  const header = (
    message: string | null,
    isOwnSeat: boolean,
    gameStatus: RoomBoardStatusModel | null = null,
  ) => (
    <RoomBoardHeader
      gameType="werewolf"
      model={{ ...EMPTY_ACTIONS, message }}
      board={{ ...SHELL_BOARD, gameStatus, isOwnSeat }}
      isAudioPlaying={false}
      identityBoard={{ progress: { viewedCount: 1, totalSeats: 2 } }}
    />
  );
  const view = render(header(null, true));
  const board = screen.getByTestId(TESTIDS.roomBoardStatus);
  expect(board).not.toHaveTextContent('请点击');
  expect(within(board).getByRole('paragraph')).toHaveTextContent('已查看 1 / 2 人');
  view.rerender(header('还差 1 人查看', true));
  expect(board).toHaveTextContent('还差 1 人查看');
  expect(board).not.toHaveTextContent('已查看');
  view.rerender(header('', false));
  expect(within(board).queryByRole('paragraph')).toBeNull();
  expect(board).not.toHaveTextContent('请点击');
  expect(board).toHaveTextContent('已查看 1 / 2 人');
  view.rerender(header('请私下查看', false));
  expect(within(board).getByRole('paragraph')).toHaveTextContent('请私下查看');
  view.rerender(header('请私下查看', true, GAME_STATUS));
  expect(board).toHaveTextContent('已投 1/5');
  expect(board).not.toHaveTextContent(/请私下查看|已查看/);
});

it('keeps a public deadline during narration without exposing a private step timer', () => {
  const deadlineAt = Date.now() + 5000;
  render(
    <RoomActionStatus
      isAudioPlaying
      model={EMPTY_ACTIONS}
      stepDeadlineAt={deadlineAt}
      board={{
        ...SHELL_BOARD,
        gameStatus: { ...GAME_STATUS, progress: { deadlineAt }, pendingSeats: null },
      }}
    />,
  );
  expect(screen.getByRole('timer')).toHaveTextContent('5 秒后揭晓');
  expect(screen.getByTestId(TESTIDS.audioWaitingMessage)).toBeVisible();
});

it('renders the shell phase status as the one compact status', () => {
  const props = {
    model: { ...EMPTY_ACTIONS, message: '轮到你描述' },
    isAudioPlaying: false,
    board: SHELL_BOARD,
  };
  const { container, rerender } = render(<RoomActionStatus {...props} />);
  expect(container.querySelectorAll('.room-compact-status')).toHaveLength(1);
  expect(container.querySelector('.room-compact-status')).toHaveTextContent('第1轮');
  expect(screen.getByTestId(TESTIDS.actionMessage)).toHaveTextContent('轮到你描述');

  // A lobby title takes over the message line, with the seat shortfall as progress.
  rerender(
    <RoomActionStatus
      {...props}
      board={{
        ...SHELL_BOARD,
        phaseLabel: '待开局',
        lobbyTitle: '等待玩家入座',
        lobbyDetail: '还差 2 人',
      }}
    />,
  );
  expect(screen.getByTestId(TESTIDS.actionMessage)).toHaveTextContent('等待玩家入座');
  expect(screen.getByText('还差 2 人')).toBeInTheDocument();
  expect(screen.queryByText('轮到你描述')).not.toBeInTheDocument();

  rerender(<RoomActionStatus {...props} isAudioPlaying />);
  expect(screen.getByTestId(TESTIDS.audioWaitingMessage)).toHaveTextContent('语音播报中…');
});

it('puts the step timer inside the prompt and hides it during narration', () => {
  const props = {
    model: { ...EMPTY_ACTIONS, message: '请选择目标' },
    isAudioPlaying: false,
    board: SHELL_BOARD,
    stepDeadlineAt: Date.now() + 5000,
  };
  const { rerender } = render(<RoomActionStatus {...props} />);
  expect(screen.getByTestId(TESTIDS.actionMessage)).toHaveTextContent('请选择目标 5 秒后结算');
  rerender(<RoomActionStatus {...props} isAudioPlaying />);
  expect(screen.queryByRole('timer')).toBeNull();
});

it('shows a status message and progress outside the board', () => {
  render(
    <RoomActionStatus
      model={{
        ...EMPTY_ACTIONS,
        message: '等待下一阶段',
        progress: { current: 1, total: 3, label: '夜晚' },
      }}
      isAudioPlaying={false}
    />,
  );
  expect(screen.getByTestId(TESTIDS.actionMessage)).toHaveTextContent('等待下一阶段');
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', '1');
});

it('falls back to the shell phase label and icon when the game status leaves them empty', () => {
  const { container } = render(
    <RoomActionStatus
      model={EMPTY_ACTIONS}
      isAudioPlaying={false}
      board={{
        ...SHELL_BOARD,
        phaseLabel: '本局结束',
        icon: 'moon-outline',
        gameStatus: { ...GAME_STATUS, context: null, icon: null, message: '卧底获胜' },
      }}
    />,
  );
  expect(container.querySelectorAll('.room-compact-status')).toHaveLength(1);
  expect(screen.getByText('本局结束')).toBeInTheDocument();
  expect(container.querySelector('.room-compact-status-context svg')).not.toBeNull();
  expect(screen.getByTestId(TESTIDS.actionMessage)).toHaveTextContent('卧底获胜');
});

it('replaces only the game message line during audio, keeping context, tracks and footnote', () => {
  const props = {
    model: {
      ...EMPTY_ACTIONS,
      message: '请选择玩家，如不使用请点击「不用技能」',
      progress: { current: 1, total: 3, label: '夜晚' },
    },
    isAudioPlaying: false,
    board: { ...SHELL_BOARD, gameStatus: GAME_STATUS },
  };
  const { container, rerender } = render(<RoomActionStatus {...props} />);
  expect(container.querySelectorAll('.room-compact-status')).toHaveLength(1);
  expect(screen.getByTestId('game-status')).toHaveTextContent('任务二 · 投票中');
  expect(screen.getByTestId(TESTIDS.actionMessage)).toHaveTextContent('已投 1/5');
  const pending = within(screen.getByTestId('pending'));
  expect(pending.getByRole('img', { name: '2号' })).toBeVisible();
  expect(pending.getByRole('img', { name: '3号' })).toBeVisible();
  expect(screen.getByTestId('footnote')).toHaveTextContent('任务一 · 成功');
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', '1');

  rerender(<RoomActionStatus {...props} isAudioPlaying />);
  expect(container.querySelectorAll('.room-compact-status')).toHaveLength(1);
  expect(screen.getByTestId(TESTIDS.audioWaitingMessage)).toHaveTextContent('语音播报中…');
  expect(screen.getByText('任务二 · 投票中')).toBeInTheDocument();
  expect(screen.getByText('任务轨道')).toBeInTheDocument();
  expect(screen.getByTestId('footnote')).toHaveTextContent('任务一 · 成功');
});

it('keeps notices inside the one bar with or without a game status, through audio', () => {
  const notices = [{ key: 'mark', text: '猩红之子：7号' }];
  const props = {
    model: { ...EMPTY_ACTIONS, message: '等待发言' },
    isAudioPlaying: false,
    board: { ...SHELL_BOARD, phaseLabel: '白天', notices },
  };
  const { container, rerender } = render(<RoomActionStatus {...props} />);
  const bars = () => container.querySelectorAll('.room-compact-status');
  expect(bars()).toHaveLength(1);
  expect(bars()[0]).toHaveTextContent('白天');
  expect(bars()[0]).toHaveTextContent('猩红之子：7号');

  rerender(<RoomActionStatus {...props} board={{ ...props.board, gameStatus: GAME_STATUS }} />);
  expect(bars()).toHaveLength(1);
  expect(screen.getByTestId('game-status')).toHaveTextContent('猩红之子：7号');

  rerender(<RoomActionStatus {...props} isAudioPlaying />);
  expect(bars()).toHaveLength(1);
  expect(bars()[0]).toHaveTextContent('语音播报中…');
  expect(screen.getAllByText(wholeText('猩红之子：7号'))).toHaveLength(1);
});
