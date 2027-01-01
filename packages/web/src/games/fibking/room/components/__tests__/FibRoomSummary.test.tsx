/** FibKing room summary preparation-state rendering tests. */
import {
  FIB_PREPARATION_STAGES,
  type FibPreparationFailureCode,
} from '@game-judge/game-engine/games/fibking/public';
import { fireEvent, render, screen, within } from '@testing-library/react';

import { TESTIDS } from '@/testids';

import { createFibBoardInfoSections } from '../../fibRoomAdapter';
import { FibRoomSummary } from '../FibRoomSummary';

const lineup = { sections: createFibBoardInfoSections(4), onRolePress: vi.fn() };

describe('FibRoomSummary', () => {
  it('collapses the public board again when play starts and keeps role previews available', () => {
    const props = {
      lineup,
      playerCount: 4,
      settings: [],
      preparationStage: null,
      preparationFailureCode: null,
    } as const;
    const view = render(<FibRoomSummary {...props} phase="viewing" />);
    // Collapsed once roles are dealt (docs/room-shell-contract.md); the content stays one tap away.
    const toggle = within(screen.getByTestId(TESTIDS.roomGameSummaryTitle)).getByRole('button');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    const role = screen.getByRole('button', { name: '瞎掰王×2' });
    fireEvent.click(role);
    expect(lineup.onRolePress).toHaveBeenCalledWith('fibber');
    view.rerender(<FibRoomSummary {...props} phase="ongoing" />);
    expect(role).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '展开板子' }));
    expect(screen.getByRole('button', { name: '瞎掰王×2' })).toBeVisible();
  });

  it.each([
    [FIB_PREPARATION_STAGES.queued, '等待选取词语'],
    [FIB_PREPARATION_STAGES.selecting, '正在选取中文词语'],
    [FIB_PREPARATION_STAGES.finalizing, '正在检查词语和释义'],
  ] as const)('shows the authoritative %s preparation stage', (preparationStage, label) => {
    render(
      <FibRoomSummary
        lineup={lineup}
        phase="preparing"
        playerCount={4}
        settings={[]}
        preparationStage={preparationStage}
        preparationFailureCode={null}
      />,
    );

    expect(screen.getByTestId(TESTIDS.fibPreparationStatus)).toHaveTextContent(label);
    expect(screen.getByRole('status')).toHaveTextContent(label);
  });

  it('shows the inventory-exhausted failure line', () => {
    render(
      <FibRoomSummary
        lineup={lineup}
        phase="preparationFailed"
        playerCount={4}
        settings={[]}
        preparationStage={null}
        preparationFailureCode={'inventoryExhausted' satisfies FibPreparationFailureCode}
      />,
    );

    expect(screen.getByTestId(TESTIDS.fibPreparationStatus)).toHaveTextContent(
      '本桌新题已用完，请等待题库更新',
    );
  });

  it('shows no failure line for a plain selection failure (the retry lives on the host console)', () => {
    render(
      <FibRoomSummary
        lineup={lineup}
        phase="preparationFailed"
        playerCount={4}
        settings={[]}
        preparationStage={null}
        preparationFailureCode={'selectionFailed' satisfies FibPreparationFailureCode}
      />,
    );

    expect(screen.queryByTestId(TESTIDS.fibPreparationStatus)).toBeNull();
    expect(screen.queryByText(/暂无可用词语/)).toBeNull();
  });

  it('hides preparation status outside the preparing phases', () => {
    const view = render(
      <FibRoomSummary
        lineup={lineup}
        phase="preparing"
        playerCount={4}
        settings={[]}
        preparationStage={FIB_PREPARATION_STAGES.finalizing}
        preparationFailureCode={null}
      />,
    );

    view.rerender(
      <FibRoomSummary
        lineup={lineup}
        phase="ongoing"
        playerCount={4}
        settings={[]}
        preparationStage={null}
        preparationFailureCode={null}
      />,
    );

    expect(screen.queryByTestId(TESTIDS.fibPreparationStatus)).toBeNull();
  });
});
