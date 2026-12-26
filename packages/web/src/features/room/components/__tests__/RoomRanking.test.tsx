import { render, screen, within } from '@testing-library/react';

import { formatRankingScore } from '@/features/room/model/rankByScore';

import { RoomRanking, type RoomRankingRoundRow, type RoomRankingRow } from '../RoomRanking';

function finalRow(seat: number, rank: number, total: number, isSelf = false): RoomRankingRow {
  return {
    seat,
    rank,
    displayName: `玩家${seat}`,
    isSelf,
    avatar: { seed: `user-${seat}`, url: null },
    value: formatRankingScore(total),
  };
}

function roundRow(seat: number, rank: number, delta: number, total: number): RoomRankingRoundRow {
  return {
    seat,
    rank,
    displayName: `玩家${seat}`,
    isSelf: false,
    avatar: { seed: `user-${seat}`, url: null },
    delta,
    total,
  };
}

describe('RoomRanking', () => {
  it('uses the supplied unit even when the row also has a score bar', () => {
    render(
      <RoomRanking
        kind="final"
        title="排名"
        rows={[{ ...finalRow(0, 1, 1040), points: 1040, value: '1,040 枚罚签' }]}
      />,
    );
    expect(screen.getByText('1,040 枚罚签')).toBeVisible();
  });
  it('groups final scores, keeps shared places and skips the stroke for zero', () => {
    render(
      <RoomRanking
        kind="final"
        title="最终排名"
        rows={[
          { ...finalRow(0, 1, 11500), points: 11500 },
          { ...finalRow(1, 2, 8750, true), points: 8750 },
          { ...finalRow(2, 2, 8750), points: 8750 },
          { ...finalRow(3, 4, 0), points: 0 },
        ]}
      />,
    );
    const banner = screen.getByRole('group', { name: '冠军' });
    expect(within(banner).getByText('11,500 分')).toBeInTheDocument();
    expect(screen.getAllByText('8,750 分')).toHaveLength(2);
    expect(screen.getAllByRole('img', { name: '第 2 名' })).toHaveLength(2);
    expect(screen.getByRole('listitem', { current: true })).toHaveTextContent('你');
    const last = screen.getByText('0 分').closest('li');
    expect(last).toHaveTextContent('玩家3');
    expect(last?.querySelector('.room-ranking-bar')).toBeNull();
  });

  it('scales against the extracted champion and never infers points from a label', () => {
    const { container, rerender } = render(
      <RoomRanking
        kind="final"
        title="排名"
        rows={[
          { ...finalRow(0, 1, 120), points: 120 },
          { ...finalRow(1, 2, 30), points: 30 },
        ]}
      />,
    );
    expect(
      container
        .querySelector<HTMLElement>('.room-ranking-bar')
        ?.style.getPropertyValue('--rank-share'),
    ).toBe('25%');
    rerender(
      <RoomRanking kind="final" title="排名" rows={[finalRow(0, 1, 120), finalRow(1, 2, 30)]} />,
    );
    expect(container.querySelector('.room-ranking-bar')).toBeNull();
    rerender(
      <RoomRanking kind="final" title="排名" rows={[{ ...finalRow(0, 1, 0), points: 0 }]} />,
    );
    expect(container.querySelector('.room-ranking-bar')).toBeNull();
  });

  it('keeps list semantics, names each rank and marks the viewer with 「你」', () => {
    render(
      <RoomRanking
        kind="standings"
        title="本局总排名"
        rows={[finalRow(0, 1, 120, true), finalRow(1, 2, 90), finalRow(2, 2, 90)]}
      />,
    );
    const list = screen.getByRole('list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveAttribute('aria-current', 'true');
    expect(rows[0]).toHaveAttribute('data-first');
    expect(within(rows[0]!).getByText('你')).toBeInTheDocument();
    expect(within(rows[1]!).queryByText('你')).toBeNull();
    expect(within(list).getAllByRole('img', { name: '第 2 名' })).toHaveLength(2);
    expect(within(rows[0]!).getByText('120 分')).toBeInTheDocument();
  });

  it('draws one champion banner for a lone winner, above the rest of the board', () => {
    render(
      <RoomRanking
        kind="final"
        title="最终排名"
        rows={[
          { ...finalRow(0, 1, 120), detail: '率先出完' },
          finalRow(1, 2, 60),
          finalRow(2, 3, 30),
        ]}
      />,
    );
    const banner = screen.getByRole('group', { name: '冠军' });
    expect(within(banner).getByText('玩家0')).toBeInTheDocument();
    expect(within(banner).getByText('120 分')).toBeInTheDocument();
    expect(within(banner).getByText('率先出完')).toBeInTheDocument();
    expect(within(banner).getByText('第 1 名')).toBeInTheDocument();
    expect(within(banner).queryByText('并列第 1')).toBeNull();
    // The champion leaves the list: the board ranks the rest.
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(2);
  });

  it('puts every tied first place in one banner marked 「并列第 1」, without the detail', () => {
    render(
      <RoomRanking
        kind="final"
        title="最终排名"
        rows={[
          { ...finalRow(0, 1, 120), detail: '甲' },
          { ...finalRow(1, 1, 120, true), detail: '乙' },
          finalRow(2, 3, 60),
        ]}
      />,
    );
    const banners = screen.getAllByRole('group', { name: '冠军' });
    expect(banners).toHaveLength(1);
    const banner = banners[0]!;
    expect(within(banner).getByText('并列第 1')).toBeInTheDocument();
    expect(within(banner).getByText('你')).toBeInTheDocument();
    expect(banner).toHaveTextContent('玩家0、玩家1你');
    expect(within(banner).queryByText('甲')).toBeNull();
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(1);
  });

  it.each([0, 1, 2, null])('attaches the self badge to the right tied name for seat %s', (self) => {
    render(
      <RoomRanking
        kind="final"
        title="最终排名"
        rows={[
          ...[0, 1, 2].map((seat) => ({
            ...finalRow(seat, 1, 120, seat === self),
            displayName: '同名',
          })),
          finalRow(3, 4, 60),
        ]}
      />,
    );
    const banner = screen.getByRole('group', { name: '冠军' });
    expect(banner).toHaveTextContent(
      [0, 1, 2].map((seat) => (seat === self ? '同名你' : '同名')).join('、'),
    );
    expect(within(banner).queryAllByText('你')).toHaveLength(self === null ? 0 : 1);
  });

  it('draws no banner when everyone ties for first', () => {
    render(
      <RoomRanking kind="final" title="最终排名" rows={[finalRow(0, 1, 0), finalRow(1, 1, 0)]} />,
    );
    expect(screen.queryByRole('group', { name: '冠军' })).toBeNull();
    expect(screen.getAllByRole('img', { name: '第 1 名' })).toHaveLength(2);
  });

  it('names the round columns and shows the round points as a pill on the running total', () => {
    const { container } = render(
      <RoomRanking
        kind="round"
        title="本张得分"
        columns={['本张', '总分']}
        rows={[roundRow(0, 1, 40, 100), roundRow(1, 2, 0, 60)]}
      />,
    );
    expect(container.querySelector('.room-ranking-columns')).toHaveTextContent('本张总分');
    const deltas = container.querySelectorAll('.room-ranking-delta');
    expect(deltas[0]).toHaveTextContent('本张+40');
    expect(deltas[1]).toHaveAttribute('data-zero', 'true');
    expect(container.querySelectorAll('.room-ranking-total')[0]).toHaveTextContent('总分100');
  });

  it('fails fast on a broken order, a duplicate seat or an impossible round total', () => {
    const silence = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() =>
      render(
        <RoomRanking kind="standings" title="t" rows={[finalRow(0, 2, 90), finalRow(1, 1, 120)]} />,
      ),
    ).toThrow('[FAIL-FAST] ranking(RoomRanking:standings)');
    expect(() =>
      render(
        <RoomRanking kind="standings" title="t" rows={[finalRow(0, 1, 90), finalRow(0, 2, 60)]} />,
      ),
    ).toThrow('duplicate seat 0');
    expect(() =>
      render(
        <RoomRanking
          kind="round"
          title="t"
          columns={['本轮', '总分']}
          rows={[roundRow(0, 1, 50, 20)]}
        />,
      ),
    ).toThrow('delta 50 total 20');
    silence.mockRestore();
  });
});
