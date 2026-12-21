/** FibKing room summary preparation-state rendering tests. */
import {
  FIB_PREPARATION_STAGES,
  type FibPreparationFailureCode,
} from '@game-judge/game-engine/games/fibking/public';
import { fireEvent, render, screen, within } from '@testing-library/react';

import { TESTIDS } from '@/testids';

import { FibRoomSummary } from '../FibRoomSummary';

describe('FibRoomSummary', () => {
  it('keeps the public board during identity viewing and removes it when play starts', () => {
    const props = {
      playerCount: 4,
      settings: [],
      preparationStage: null,
      preparationFailureCode: null,
    } as const;
    const view = render(
      <FibRoomSummary {...props} phase="viewing">
        公开角色
      </FibRoomSummary>,
    );
    // Collapsed once roles are dealt (docs/room-shell-contract.md); the content stays one tap away.
    const toggle = within(screen.getByTestId(TESTIDS.roomGameSummaryTitle)).getByRole('button');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByText('公开角色')).toBeVisible();
    view.rerender(
      <FibRoomSummary {...props} phase="ongoing">
        公开角色
      </FibRoomSummary>,
    );
    expect(screen.queryByText('公开角色')).not.toBeInTheDocument();
  });

  it.each([
    [FIB_PREPARATION_STAGES.queued, '等待选取词语'],
    [FIB_PREPARATION_STAGES.selecting, '正在选取中文词语'],
    [FIB_PREPARATION_STAGES.finalizing, '正在检查词语和释义'],
  ] as const)('shows the authoritative %s preparation stage', (preparationStage, label) => {
    render(
      <FibRoomSummary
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
        phase="preparing"
        playerCount={4}
        settings={[]}
        preparationStage={FIB_PREPARATION_STAGES.finalizing}
        preparationFailureCode={null}
      />,
    );

    view.rerender(
      <FibRoomSummary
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
