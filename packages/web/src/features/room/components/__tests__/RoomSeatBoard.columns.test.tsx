/**
 * Seat board columns: the column room keeps the window width's count; the split room's pane takes
 * its count from the seats (three up to six, four up to twelve, five beyond) and fits its height.
 */
import { render, screen } from '@testing-library/react';

import { RoomSeatBoard } from '@/features/room/components/RoomSeatBoard';
import type { RoomSeatViewModel } from '@/features/room/model/RoomSeatDataSource';
import type { RoomSeatBoardModel } from '@/features/room/model/RoomShellModel';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';
import type { WindowArrangement } from '@/theme/windowClass';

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
    visuallyDisabled: false,
    onSeatPress: () => {},
    onBotSeatLongPress: null,
  };
}

function renderGrid(count: number, arrangement: WindowArrangement) {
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
    [390, '4'],
    [600, '5'],
    [768, '6'],
  ])(
    'column room: a %ipx layout viewport takes %s columns, whatever the seat count',
    (width, columns) => {
      // The board's one measure (`useViewportWidth`) is the root's clientWidth.
      Object.defineProperty(document.documentElement, 'clientWidth', {
        configurable: true,
        value: width,
      });
      try {
        expect(renderGrid(5, 'column')).toEqual({ fit: 'column', columns });
      } finally {
        Reflect.deleteProperty(document.documentElement, 'clientWidth');
      }
    },
  );
});
