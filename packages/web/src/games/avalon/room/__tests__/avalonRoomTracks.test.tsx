import {
  type AvalonViewModel,
  getAvalonViewModel,
} from '@game-judge/game-engine/games/avalon/public';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RoomTracks } from '@/features/room/components/RoomTracks';
import { playAvalonTestGame } from '@/test-utils/avalonState';

import { buildAvalonRoomTracks } from '../avalonRoomTracks';

function AvalonTracks({ view }: { readonly view: AvalonViewModel }) {
  return <RoomTracks tracks={buildAvalonRoomTracks(view)} />;
}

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

it('keeps the final proposal track without a current attempt after the game ends', () => {
  const state = playAvalonTestGame(3);
  render(<AvalonTracks view={getAvalonViewModel(state, 0)} />);
  const track = screen.getByRole('list', { name: '组队次数' });
  expect(within(track).queryByRole('img', { name: /当前/ })).not.toBeInTheDocument();
  expect(within(track).getByRole('img', { name: /已通过/ })).toHaveAttribute(
    'data-state',
    'success',
  );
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

it('draws each mission as one number in a circle with its rule underneath', () => {
  const view = getAvalonViewModel(playAvalonTestGame(0), 0);
  const track = buildAvalonRoomTracks(view)[0];
  if (track?.layout !== 'cells') throw new Error('Expected the mission track to be cells');
  render(<AvalonTracks view={view} />);
  const list = screen.getByRole('list', { name: '任务轨道' });
  for (const cell of track.cells) {
    const space = within(list).getByRole('button', { name: `${cell.accessibleLabel}，查看规则` });
    expect(space).toHaveTextContent(new RegExp(`^${cell.value}$`));
  }
  expect(within(list).queryByText(/任务\d/)).not.toBeInTheDocument();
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

it('sums up the proposal attempts in one line under the dots', () => {
  const view = getAvalonViewModel(playAvalonTestGame(0), 0);
  render(<AvalonTracks view={view} />);
  expect(
    screen.getByText(`第 1 / ${view.vetoLimit} 次 · 第 ${view.vetoLimit} 次自动通过`),
  ).toBeVisible();
});
