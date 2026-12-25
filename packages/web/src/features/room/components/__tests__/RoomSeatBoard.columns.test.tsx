/**
 * Seat board columns: the column room uses the grid width; the split room's pane takes
 * its count from the seats (three up to six, four up to twelve, five beyond) and fits its height.
 */
import { render, screen } from '@testing-library/react';

import { RoomSeatBoard } from '@/features/room/components/RoomSeatBoard';
import type { RoomArrangement } from '@/features/room/hooks/useRoomLayout';
import type { RoomSeatViewModel } from '@/features/room/model/RoomSeatDataSource';
import type { RoomSeatBoardModel } from '@/features/room/model/RoomShellModel';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';

function seat(index: number): RoomSeatViewModel {
  return {
    seat: index,
    player: null,
    isSelf: false,
    highlight: 'none',
    secondaryLabel: null,
    showReadyBadge: false,
    statusBadge: null,
    indicators: null,
    isStatusEmphasized: false,
    showLevel: false,
    decorationsEnabled: false,
  };
}

function board(count: number): RoomSeatBoardModel {
  const seats = Array.from({ length: count }, (_, index) => seat(index));
  return {
    source: { count, revision: 1, getSeat: (index) => seats[index]! },
    emptySeatAction: 'take',
    visuallyDisabled: false,
    onSeatPress: () => {},
    onBotSeatLongPress: null,
  };
}

function renderGrid(count: number, arrangement: RoomArrangement) {
  render(<RoomSeatBoard model={board(count)} arrangement={arrangement} />, {
    wrapper: keyGroupWrapper(),
  });
  const grid = screen.getByTestId(TESTIDS.roomSeatGrid);
  return { fit: grid.dataset.fit, columns: grid.style.getPropertyValue('--seat-columns') };
}

describe('RoomSeatBoard columns', () => {
  it.each([
    [3, '3'],
    [5, '3'],
    [6, '3'],
    [7, '4'],
    [12, '4'],
    [13, '5'],
    [18, '5'],
  ])('split pane: %i seats take %s columns and fit the pane', (count, columns) => {
    expect(renderGrid(count, 'split')).toEqual({ fit: 'pane', columns });
  });

  it.each([
    [350, 5, '4'],
    [350, 6, '4'],
    [568, 5, '5'],
    [568, 6, '5'],
    [567, 12, '4'],
    [568, 12, '5'],
    [731, 12, '5'],
    [732, 12, '6'],
  ])('column room: at %ipx, %i seats take %s columns', (width, count, columns) => {
    const measure = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: Element,
    ) {
      return this.classList.contains('seat-grid') ? width : 0;
    });
    try {
      expect(renderGrid(count, 'column')).toEqual({ fit: 'column', columns });
    } finally {
      measure.mockRestore();
    }
  });
});
