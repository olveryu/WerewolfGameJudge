import { render, screen, within } from '@testing-library/react';

import { RoomRanking, type RoomRankingRoundRow, type RoomRankingRow } from '../RoomRanking';

function finalRow(seat: number, rank: number, total: number, isSelf = false): RoomRankingRow {
  return {
    seat,
    rank,
    displayName: `玩家${seat}`,
    isSelf,
    avatar: { seed: `user-${seat}`, url: null },
    value: `${total} 分`,
    bar: { base: total / 120, gain: 0 },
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
    bar: { base: (total - delta) / 120, gain: delta / 120 },
  };
}

describe('RoomRanking', () => {
  it('keeps list semantics and names each rank for assistive technology', () => {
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
    expect(within(list).getAllByRole('img', { name: '第 2 名' })).toHaveLength(2);
    expect(within(rows[0]!).getByText('120 分')).toBeInTheDocument();
  });

  it('spotlights every first place in a final ranking, but no one when everyone ties', () => {
    const { container, rerender } = render(
      <RoomRanking
        kind="final"
        title="最终排名"
        rows={[finalRow(0, 1, 120), finalRow(1, 1, 120), finalRow(2, 3, 60)]}
      />,
    );
    expect(container.querySelectorAll('[data-champion]')).toHaveLength(2);
    // The champion keeps its rank in text, though the trophy replaces the corner badge.
    expect(screen.getAllByText('第 1 名')).toHaveLength(2);

    rerender(
      <RoomRanking kind="final" title="最终排名" rows={[finalRow(0, 1, 0), finalRow(1, 1, 0)]} />,
    );
    expect(container.querySelectorAll('[data-champion]')).toHaveLength(0);
    expect(screen.getAllByRole('img', { name: '第 1 名' })).toHaveLength(2);
  });

  it('shows the round points as a tile on the running total, marking zero', () => {
    const { container } = render(
      <RoomRanking
        kind="round"
        title="本轮得分"
        rows={[roundRow(0, 1, 40, 100), roundRow(1, 2, 0, 60)]}
      />,
    );
    const deltas = container.querySelectorAll('.room-ranking-delta');
    expect(deltas[0]).toHaveTextContent('本轮+40');
    expect(deltas[1]).toHaveAttribute('data-zero', 'true');
    expect(screen.getAllByText('总分')).toHaveLength(2);
  });

  it('fails fast on a broken order, a duplicate seat or an impossible bar', () => {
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
          kind="final"
          title="t"
          rows={[{ ...finalRow(0, 1, 90), bar: { base: 0.8, gain: 0.4 } }]}
        />,
      ),
    ).toThrow('seat 0 bar');
    expect(() =>
      render(
        <RoomRanking
          kind="round"
          title="t"
          rows={[{ ...roundRow(0, 1, 50, 20), bar: { base: 0, gain: 0.2 } }]}
        />,
      ),
    ).toThrow('delta 50 total 20');
    silence.mockRestore();
  });
});
