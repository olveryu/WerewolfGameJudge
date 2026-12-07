/**
 * AvalonIdentityReveal: the effective seat's own card through Avalon's real adapter — the role
 * name plate, the faction row in place of a repeated 「身份」 row, nothing without a role, and
 * 「知道了」 drawn from the room's group: busy while it records the view, held while another
 * room command runs.
 */
import { render, screen, within } from '@testing-library/react';

import {
  ROLE_VIEWED_ACTION_KEY,
  type RoleViewing,
} from '@/features/room/controllers/useRoleViewing';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';

import { AvalonIdentityReveal } from '../components/AvalonIdentityReveal';

function viewing(overrides: Partial<RoleViewing> = {}): RoleViewing {
  return {
    isOpen: true,
    entrance: 'review',
    acknowledgeKey: {
      submit: commandSubmitKey(ROLE_VIEWED_ACTION_KEY, '查看身份', async () => true),
    },
    open: vi.fn(),
    ...overrides,
  };
}

function confirmKey(): HTMLElement {
  return screen.getByTestId(TESTIDS.roleCardConfirmButton);
}

describe('AvalonIdentityReveal', () => {
  it("shows the seat's role with its faction in the left column", () => {
    render(<AvalonIdentityReveal viewing={viewing()} roleId="merlin" seat={0} />, {
      wrapper: keyGroupWrapper(),
    });

    expect(screen.getByTestId(TESTIDS.roleCardModal)).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.roleCardName)).toHaveTextContent('梅林');
    const info = document.querySelector('.identity-reveal-info');
    if (!(info instanceof HTMLElement)) throw new Error('Missing the reveal info column');
    expect(within(info).getByText('阵营')).toBeInTheDocument();
    expect(within(info).queryByText('身份')).toBeNull();
  });

  it('renders nothing without a role (no card, no dialog)', () => {
    render(<AvalonIdentityReveal viewing={viewing()} roleId={null} seat={0} />, {
      wrapper: keyGroupWrapper(),
    });

    expect(screen.queryByTestId(TESTIDS.roleCardModal)).toBeNull();
  });

  it('draws 知道了 busy while it records the view', () => {
    render(<AvalonIdentityReveal viewing={viewing()} roleId="merlin" seat={0} />, {
      wrapper: keyGroupWrapper({ inFlight: true, pendingKey: ROLE_VIEWED_ACTION_KEY }),
    });

    expect(confirmKey()).toHaveAttribute('aria-busy', 'true');
    expect(confirmKey()).toBeEnabled();
  });

  it('holds 知道了 while another room command runs', () => {
    render(<AvalonIdentityReveal viewing={viewing()} roleId="merlin" seat={0} />, {
      wrapper: keyGroupWrapper({ inFlight: true, pendingKey: 'other-command' }),
    });

    expect(confirmKey()).not.toHaveAttribute('aria-busy');
    expect(confirmKey()).toBeDisabled();
  });
});
