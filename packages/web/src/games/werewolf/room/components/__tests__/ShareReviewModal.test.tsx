import { fireEvent, render, screen } from '@testing-library/react';

import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { keyGroupWrapper } from '@/test-utils/keyGroup';

import { ShareReviewModal } from '../ShareReviewModal';

const SEATS = [
  { seat: 1, displayName: '玩家2' },
  { seat: 2, displayName: '玩家3' },
  { seat: 3, displayName: '玩家4' },
];

/** The grant's confirm key, as the room builds it: it submits the picked seats. */
function confirmKeyFor(onConfirm: (seats: readonly number[]) => void) {
  return (seats: readonly number[]) =>
    commandSubmitKey('share-review', '授权查看复盘', async () => {
      onConfirm(seats);
    });
}

describe('ShareReviewModal', () => {
  it('seeds the draft from the authorized seats that are offered', () => {
    const onConfirm = vi.fn();
    render(
      <ShareReviewModal
        open
        onExitComplete={() => undefined}
        seats={SEATS}
        currentAllowedSeats={[0, 2]}
        confirmKey={confirmKeyFor(onConfirm)}
        onClose={vi.fn()}
      />,
      { wrapper: keyGroupWrapper() },
    );

    fireEvent.click(screen.getByRole('button', { name: '确认' }));

    expect(onConfirm).toHaveBeenCalledWith([2]);
  });

  it('keeps the draft when the parent re-renders with fresh prop references', () => {
    const onConfirm = vi.fn();
    const view = render(
      <ShareReviewModal
        open
        onExitComplete={() => undefined}
        seats={SEATS}
        currentAllowedSeats={[]}
        confirmKey={confirmKeyFor(onConfirm)}
        onClose={vi.fn()}
      />,
      { wrapper: keyGroupWrapper() },
    );

    fireEvent.click(screen.getByText(/玩家3/));
    fireEvent.click(screen.getByText(/玩家4/));

    // A room snapshot re-render hands down new arrays with the same content.
    view.rerender(
      <ShareReviewModal
        open
        onExitComplete={() => undefined}
        seats={SEATS.map((seat) => ({ ...seat }))}
        currentAllowedSeats={[]}
        confirmKey={confirmKeyFor(onConfirm)}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '确认' }));

    expect(onConfirm).toHaveBeenCalledWith([2, 3]);
  });

  function renderInFlight(pendingKey: string) {
    render(
      <ShareReviewModal
        open
        onExitComplete={() => undefined}
        seats={SEATS}
        currentAllowedSeats={[2]}
        confirmKey={confirmKeyFor(vi.fn())}
        onClose={vi.fn()}
      />,
      { wrapper: keyGroupWrapper({ inFlight: true, pendingKey }) },
    );
    return screen.getByRole('button', { name: /确认/ });
  }

  it('draws the confirm key busy while its own grant runs, still focusable', () => {
    const confirm = renderInFlight('share-review');
    expect(confirm).not.toBeDisabled();
    expect(confirm).toHaveAttribute('aria-busy', 'true');
  });

  it('holds the confirm key while another room command runs', () => {
    const confirm = renderInFlight('other-command');
    expect(confirm).toBeDisabled();
    expect(confirm).not.toHaveAttribute('aria-busy');
  });
});
