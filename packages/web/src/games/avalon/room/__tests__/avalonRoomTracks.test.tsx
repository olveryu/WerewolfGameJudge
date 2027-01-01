import {
  type AvalonViewModel,
  getAvalonViewModel,
} from '@game-judge/game-engine/games/avalon/public';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RoomTracks } from '@/features/room/components/RoomTracks';
import { playAvalonTestGame } from '@/test-utils/avalonState';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';

import { avalonBrief, isEarlyStrikeActive } from '../avalonBoardStatus';
import { buildAvalonRoomTracks } from '../avalonRoomTracks';
import { resolveAvalonTask } from '../policy/avalonInteractionPolicy';

function tracksFor(view: AvalonViewModel, earlyStrike = false) {
  return buildAvalonRoomTracks(
    view,
    seatSource(Array.from({ length: view.playerCount }, (_, index) => seatViewModel(index))),
    earlyStrike,
  );
}

function AvalonTracks({ view }: { readonly view: AvalonViewModel }) {
  return <RoomTracks tracks={tracksFor(view)} />;
}

it('keeps an individual instruction even when it reads like the public phase', () => {
  const vote = getAvalonViewModel(playAvalonTestGame(1, 0, 'vote'), 0);
  const task = resolveAvalonTask(vote);
  expect(avalonBrief(task, '提案投票中').message).toBe('提案投票中');
  expect(avalonBrief(task, null).message).toBe('请为队伍投票');
  const submitted = resolveAvalonTask({
    ...vote,
    myBallot: 'reject',
    pendingVoteSeats: [1, 2],
  });
  expect(avalonBrief(submitted, null).message).toBeNull();
});

it('keeps full lady names, actions and the target comma together before confirmation', () => {
  const view = getAvalonViewModel(playAvalonTestGame(1), 2);
  const watching = (targetSeat: number | null) =>
    avalonBrief(
      resolveAvalonTask({
        ...view,
        phase: 'lady',
        seats: view.seats.map((entry) => ({ ...entry, displayName: `小雨 晚安${entry.seat}` })),
        lady: {
          holderSeat: 3,
          targetSeat,
          examinedSeats: [3],
          canCheck: false,
          needsAcknowledge: false,
        },
      }),
      null,
    ).message;
  expect(watching(null)).toEqual(['4 号 · 小雨 晚安3', ' ', '正在查验']);
  expect(watching(0)).toEqual([
    '4 号 · 小雨 晚安3',
    ' ',
    '已选择查验',
    ' ',
    '1 号 · 小雨 晚安0，',
    '等待持有人确认结果',
  ]);
});

it('switches from empty positions to the public preselection and then the proposed team', () => {
  const state = playAvalonTestGame(1);
  const view = getAvalonViewModel(state, 0);
  const { rerender } = render(<AvalonTracks view={view} />);
  const heading = `${state.leaderSeat + 1} 号队长 · 3 人`;
  expect(screen.getByRole('img', { name: `${heading}，待选队员` })).toHaveTextContent('待选队员');
  rerender(<AvalonTracks view={{ ...view, preselectedSeats: [0, 2, 4] }} />);
  expect(screen.getByRole('img', { name: `${heading}，预选队伍 1、3、5 号` })).toHaveTextContent(
    '135预选队伍',
  );
  const voting = getAvalonViewModel(playAvalonTestGame(1, 0, 'vote'), null);
  rerender(<AvalonTracks view={voting} />);
  expect(screen.getByRole('img', { name: /提案队伍 1、2、3 号/ })).toBeVisible();
  expect(screen.queryByText('预选队伍')).toBeNull();
  rerender(<AvalonTracks view={getAvalonViewModel(playAvalonTestGame(1, 0, 'quest'), 0)} />);
  expect(screen.getByRole('img', { name: /本轮队员 1、2、3 号/ })).toHaveTextContent('123本轮队员');
});

it.each([{ seats: [0, 0, 2] }, { seats: [0, 1, 5] }, { seats: [0, 1] }])(
  'rejects invalid public seats $seats',
  ({ seats }) => {
    const view = getAvalonViewModel(playAvalonTestGame(1), 0);
    expect(() => tracksFor({ ...view, preselectedSeats: seats })).toThrow(
      'Invalid public Avalon lineup',
    );
  },
);

it('keeps early strike separate from nomination through confirmation and restores the public board on cancel', () => {
  const state = playAvalonTestGame(1);
  const assassin = Array.from({ length: state.config.numberOfPlayers }, (_, seat) =>
    getAvalonViewModel(state, seat),
  ).find((view) => view.isAssassin);
  if (!assassin) throw new Error('Missing assassin');
  const target = assassin.mySeat === 0 ? 1 : 0;
  const active = isEarlyStrikeActive(assassin, false, { mode: 'earlyStrike' });
  expect(isEarlyStrikeActive(assassin, true, null)).toBe(true);
  expect(active).toBe(true);
  expect(avalonBrief(resolveAvalonTask(assassin), null, active, target).message).toContain(
    `P${target}`,
  );
  expect(tracksFor(assassin, active).map((track) => track.layout)).toEqual(['cells']);
  expect(isEarlyStrikeActive(getAvalonViewModel(state, null), true, null)).toBe(false);
  const cancelled = isEarlyStrikeActive(assassin, false, null);
  expect(tracksFor(assassin, cancelled).map((track) => track.layout)).toEqual([
    'lineup',
    'cells',
    'dots',
  ]);
});

it('marks the first and next mission even before a proposal is recorded', () => {
  const first = playAvalonTestGame(0);
  const { rerender } = render(<AvalonTracks view={getAvalonViewModel(first, 0)} />);
  const firstTrack = screen.getByRole('list', { name: '任务轨道' });
  expect(within(firstTrack).getByRole('button', { name: /^任务1，/ })).toHaveAttribute(
    'data-state',
    'current',
  );
  const next = playAvalonTestGame(1);
  rerender(<AvalonTracks view={getAvalonViewModel(next, 0)} />);
  const nextTrack = screen.getByRole('list', { name: '任务轨道' });
  expect(
    within(nextTrack).getByRole('button', { name: /^任务1，.*失败，查看规则$/ }),
  ).toHaveAttribute('data-state', 'fail');
  expect(within(nextTrack).getByRole('button', { name: /^任务2，/ })).toHaveAttribute(
    'data-state',
    'current',
  );
});

it('keeps only the mission outcomes when no more proposals can be made', () => {
  const state = playAvalonTestGame(3);
  render(<AvalonTracks view={getAvalonViewModel(state, 0)} />);
  expect(screen.queryByRole('list', { name: '组队次数' })).toBeNull();
  expect(screen.getAllByRole('button', { name: /失败，查看规则/ })).toHaveLength(3);
});

it('shows the last automatic proposal after a migrated final rejection', () => {
  const view = getAvalonViewModel(playAvalonTestGame(1), 0);
  const record = view.roundHistory[0];
  const proposal = record?.proposals[0];
  if (record === undefined || proposal === undefined) throw new Error('Expected proposal history');
  const rejected = { ...proposal, approved: false, automatic: false };
  const automatic = { ...proposal, approved: true, automatic: true };
  render(
    <AvalonTracks
      view={{
        ...view,
        phase: 'questResult',
        vetoLimit: 3,
        roundHistory: [{ ...record, proposals: [rejected, rejected, rejected, automatic] }],
      }}
    />,
  );
  const track = screen.getByRole('list', { name: '组队次数' });
  expect(within(track).getAllByRole('img', { name: /已否决/ })).toHaveLength(2);
  expect(within(track).getByRole('img', { name: /已通过/ })).toHaveAttribute(
    'data-state',
    'success',
  );
});

it('keeps team sizes inside the spaces and marks the current round underneath', () => {
  const view = getAvalonViewModel(playAvalonTestGame(0), 0);
  const track = tracksFor(view).find(({ key }) => key === 'quests');
  if (track?.layout !== 'cells') throw new Error('Expected the mission track to be cells');
  render(<AvalonTracks view={view} />);
  const list = screen.getByRole('list', { name: '任务轨道' });
  for (const cell of track.cells) {
    const space = within(list).getByRole('button', { name: `${cell.accessibleLabel}，查看规则` });
    expect(space).toHaveTextContent(new RegExp(`^${cell.value}$`));
  }
  expect(within(list).queryByText(/任务\d/)).not.toBeInTheDocument();
  expect(within(list).getByText('本轮')).toBeVisible();
});

it('explains the printed threshold and conditional Lady check without a private result', async () => {
  const view = getAvalonViewModel(playAvalonTestGame(0), 0);
  render(<AvalonTracks view={{ ...view, playerCount: 9 }} />);
  await userEvent.click(screen.getByRole('button', { name: /任务4，5人，需2张失败牌/ }));
  const dialog = screen.getByRole('dialog', { name: '第 4 轮任务 · 5 人' });
  expect(dialog).toHaveTextContent('至少 2 张失败牌才失败');
  expect(dialog).toHaveTextContent('若还要继续做任务');
  expect(dialog).toHaveTextContent('私下只看阵营');
});

it('shows the automatic threshold without repeating the current proposal number', () => {
  const view = getAvalonViewModel(playAvalonTestGame(0), 0);
  render(<AvalonTracks view={view} />);
  expect(screen.getByText(`第 ${view.vetoLimit} 次自动通过`)).toBeVisible();
});
