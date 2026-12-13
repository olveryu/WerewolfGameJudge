import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import type { RoomRankingRow } from '@/features/room/components/RoomRanking';
import { RoomStageHud } from '@/features/room/components/RoomStageHud';
import { seatSource } from '@/test-utils/roomSeat';

import { DrawGuessRankingSheet } from '../components/DrawGuessRanking';

function row(
  seat: number,
  displayName: string,
  rank: number,
  total: number,
  isSelf = false,
): RoomRankingRow {
  return {
    seat,
    rank,
    displayName,
    isSelf,
    avatar: { seed: `user-${seat}`, url: null },
    value: `${total} 分`,
    bar: { base: total / 120, gain: 0 },
  };
}

const rows: readonly RoomRankingRow[] = [
  row(0, '小满', 1, 120, true),
  row(1, '阿青', 1, 120),
  row(2, '木木', 3, 90),
];

/** The room wiring: the shared HUD draws the entry, the game owns the sheet it opens. */
function RankingHarness() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <RoomStageHud
        gameType="drawguess"
        hud={{
          chips: [],
          roster: null,
          timer: null,
          secondaryChips: [{ key: 'score', label: '我 0 分', detail: null, tone: 'neutral' }],
        }}
        seats={seatSource([])}
        canTakeOverBots={{ isAllowed: false, reason: null }}
        controlledSeat={null}
        action={{ label: '总排名', isOpen, onOpen: () => setIsOpen(true) }}
      />
      {isOpen && <DrawGuessRankingSheet open rows={rows} onClose={() => setIsOpen(false)} />}
    </>
  );
}

describe('DrawGuessRankingSheet', () => {
  it('opens the live cumulative leaderboard, preserves ties, and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<RankingHarness />);

    const trigger = screen.getByRole('button', { name: '总排名' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);

    expect(await screen.findByRole('heading', { name: '本局总排名' })).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: '第 1 名' })).toHaveLength(2);
    expect(screen.getByRole('img', { name: '第 3 名' })).toBeInTheDocument();
    expect(screen.getByText('90 分')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    // The sheet plays its exit before the harness drops it.
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: '本局总排名' })).not.toBeInTheDocument(),
    );
    expect(trigger).toHaveFocus();
  });
});
