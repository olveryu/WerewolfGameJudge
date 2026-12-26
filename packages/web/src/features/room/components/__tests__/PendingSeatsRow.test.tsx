import { render, screen } from '@testing-library/react';

import { PendingSeatsRow } from '@/features/room/components/PendingSeatsRow';

describe('PendingSeatsRow', () => {
  it('renders the label and one dot per pending seat', () => {
    render(<PendingSeatsRow kind="vote" eligibleCount={3} seats={[1, 3]} testId="pending-seats" />);

    expect(screen.getByTestId('pending-seats-label')).toHaveTextContent('未投票：');
    expect(screen.getByTestId('pending-seats-seat-1')).toHaveAccessibleName('2号');
    expect(screen.getByTestId('pending-seats-seat-3')).toHaveAccessibleName('4号');
  });

  it('uses the eligible voters, not seat range, and never collapses team plays', () => {
    const { rerender } = render(<PendingSeatsRow kind="vote" eligibleCount={2} seats={[1, 7]} />);
    expect(screen.getByText('全员待投')).toBeVisible();
    expect(screen.queryByLabelText('8号')).toBeNull();
    rerender(<PendingSeatsRow kind="play" seats={[1, 7]} />);
    expect(screen.getByLabelText('8号')).toBeVisible();
    expect(screen.queryByText('全员待投')).toBeNull();
  });

  it('renders nothing when no seat is pending', () => {
    render(<PendingSeatsRow kind="vote" eligibleCount={3} seats={[]} testId="pending-seats" />);

    expect(screen.queryByTestId('pending-seats')).toBeNull();
  });
});
