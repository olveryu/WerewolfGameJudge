/**
 * AvalonIdentityReveal: the effective seat's own card through Avalon's real adapter — the role
 * name plate, the faction row in place of a repeated 「身份」 row, nothing without a role, and the
 * busy key while the view is recorded or another room command is in flight.
 */
import { render, screen, within } from '@testing-library/react';

import type { RoleViewing } from '@/features/room/controllers/useRoleViewing';
import { TESTIDS } from '@/testids';

import { AvalonIdentityReveal } from '../components/AvalonIdentityReveal';

function viewing(overrides: Partial<RoleViewing> = {}): RoleViewing {
  return {
    isOpen: true,
    isPending: false,
    entrance: 'review',
    isConfirmationDisabled: false,
    open: vi.fn(),
    close: vi.fn(),
    ...overrides,
  };
}

function confirmKey(): HTMLElement {
  return screen.getByTestId(TESTIDS.roleCardConfirmButton);
}

describe('AvalonIdentityReveal', () => {
  it("shows the seat's role with its faction in the left column", () => {
    render(<AvalonIdentityReveal viewing={viewing()} roleId="merlin" seat={0} />);

    expect(screen.getByTestId(TESTIDS.roleCardModal)).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.roleCardName)).toHaveTextContent('梅林');
    const info = document.querySelector('.identity-reveal-info');
    if (!(info instanceof HTMLElement)) throw new Error('Missing the reveal info column');
    expect(within(info).getByText('阵营')).toBeInTheDocument();
    expect(within(info).queryByText('身份')).toBeNull();
  });

  it('renders nothing without a role (no card, no dialog)', () => {
    render(<AvalonIdentityReveal viewing={viewing()} roleId={null} seat={0} />);

    expect(screen.queryByTestId(TESTIDS.roleCardModal)).toBeNull();
  });

  it.each([
    ['the view is being recorded', { isPending: true }],
    ['another room command is in flight', { isConfirmationDisabled: true }],
  ] as const)('shows the busy key while %s', (_, overrides) => {
    render(<AvalonIdentityReveal viewing={viewing(overrides)} roleId="merlin" seat={0} />);

    expect(confirmKey()).toHaveAttribute('aria-busy', 'true');
  });
});
