/**
 * The werewolf role introduction (the identity card's `intro` entry): presented identity, the
 * faction row, the variant switch in the left column, and the keys 关闭 / AI 攻略 / board.
 */
import type { RoleId } from '@game-judge/game-engine/games/werewolf/public';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps, ReactElement } from 'react';

import { confirmAction } from '@/features/room/confirm';
import { RoleCardSimple } from '@/games/werewolf/components/RoleCardSimple';
import {
  type AssistantBridgeAsk,
  registerAssistantBridge,
} from '@/services/assistant/assistantBridge';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';

vi.mock('@/features/room/confirm', () => ({ confirmAction: vi.fn() }));

function confirmAIGuide(roleName: string): void {
  expect(confirmAction).toHaveBeenCalledWith({
    label: `让 AI 分析「${roleName}」的玩法`,
    onConfirm: expect.any(Function) as unknown,
  });
  const confirm = vi.mocked(confirmAction).mock.calls[0]?.[0].onConfirm;
  if (confirm === undefined) throw new Error('Expected the AI confirmation callback');
  act(() => void confirm());
}

let unregisterAssistant: (() => void) | null = null;

function mountWerewolfAssistant(listener: (request: AssistantBridgeAsk) => void): void {
  act(() => {
    unregisterAssistant = registerAssistantBridge('werewolf', listener, vi.fn());
  });
}

/** Renders the card and waits for its scene and portrait to decode (test/setup.ts resolves them). */
async function renderCard(ui: ReactElement) {
  // The board key sits in the config page's key group (its draft freezes with it).
  const result = render(ui, { wrapper: keyGroupWrapper() });
  await waitFor(() =>
    expect(document.querySelector('.identity-reveal-scene')).toHaveAttribute('data-ready', 'true'),
  );
  return result;
}

const defaultProps: ComponentProps<typeof RoleCardSimple> = {
  visible: true,
  roleId: 'wolf',
  onClose: vi.fn<() => void>(),
  showRealIdentity: false,
  variant: null,
  board: null,
};

describe('RoleCardSimple', () => {
  afterEach(() => {
    if (unregisterAssistant !== null) act(() => unregisterAssistant?.());
    unregisterAssistant = null;
    vi.mocked(confirmAction).mockClear();
  });

  it('renders nothing when not visible', () => {
    render(<RoleCardSimple {...defaultProps} visible={false} />);
    expect(screen.queryByText('狼人')).not.toBeInTheDocument();
  });

  it('renders nothing when roleId is null', () => {
    render(<RoleCardSimple {...defaultProps} roleId={null} />);
    expect(screen.queryByText('狼人')).not.toBeInTheDocument();
  });

  it('shows the role name on the plate, the faction row and the portrait, coloured by nothing', async () => {
    await renderCard(<RoleCardSimple {...defaultProps} />);
    expect(screen.getByRole('heading', { level: 1, name: '狼人' })).toBeInTheDocument();
    expect(screen.getByText('狼人阵营')).toBeInTheDocument();
    expect(document.querySelector('img.role-portrait')).toHaveAttribute(
      'src',
      expect.stringMatching(/wolf/),
    );
    const html = screen.getByTestId(TESTIDS.roleCardModal).outerHTML;
    expect(html).not.toMatch(/data-(alignment|faction|tone)=/);
  });

  it('closes from 关闭 and from Escape', async () => {
    const onClose = vi.fn<() => void>();
    await renderCard(<RoleCardSimple {...defaultProps} onClose={onClose} />);

    fireEvent.click(screen.getByTestId(TESTIDS.roleIntroCloseButton));
    expect(onClose).toHaveBeenCalledTimes(1);

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
  });

  it('orders the keys 关闭, AI 攻略, then the board key, the one filled key', async () => {
    mountWerewolfAssistant(vi.fn());
    await renderCard(
      <RoleCardSimple
        {...defaultProps}
        board={{
          selected: false,
          onToggle: vi.fn(),
        }}
      />,
    );
    const keys = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.identity-reveal-confirm button'),
    );
    expect(keys.map((key) => key.textContent)).toEqual(['关闭', 'AI 攻略', '加入板子']);
    expect(keys.map((key) => key.dataset.variant)).toEqual([
      'stage-secondary',
      'stage-secondary',
      'stage-primary',
    ]);
  });

  it.each([
    ['seer', '神职阵营', '预言家'],
    ['villager', '好人阵营', '平民'],
    ['witch', '神职阵营', '女巫'],
    ['hunter', '神职阵营', '猎人'],
  ] satisfies [RoleId, string, string][])(
    'shows %s with its faction',
    async (roleId, faction, name) => {
      await renderCard(<RoleCardSimple {...defaultProps} roleId={roleId} />);
      expect(screen.getByText(faction)).toBeInTheDocument();
      expect(screen.getByText(name)).toBeInTheDocument();
    },
  );

  it('shows no board key without a board action', async () => {
    await renderCard(<RoleCardSimple {...defaultProps} />);

    expect(screen.queryByRole('button', { name: '加入板子' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '移出板子' })).not.toBeInTheDocument();
  });

  it.each([
    [false, '加入板子'],
    [true, '移出板子'],
  ] as const)('shows the board action (%s → %s)', async (isBoardSelected, label) => {
    const onBoardAction = vi.fn<() => void>();
    await renderCard(
      <RoleCardSimple
        {...defaultProps}
        board={{
          selected: isBoardSelected,
          onToggle: onBoardAction,
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: label }));

    expect(onBoardAction).toHaveBeenCalledTimes(1);
  });

  it('switches variants from the left column and shows the active variant', async () => {
    const onVariantSelect = vi.fn<(variantId: RoleId) => void>();
    await renderCard(
      <RoleCardSimple
        {...defaultProps}
        roleId="witch"
        showRealIdentity
        variant={{ ids: ['witch', 'poisoner'], active: 'poisoner', onSelect: onVariantSelect }}
      />,
    );

    expect(screen.getByTestId(TESTIDS.configVariantOption('poisoner'))).toHaveAttribute(
      'data-state',
      'checked',
    );
    await userEvent.click(screen.getByRole('radio', { name: '女巫' }));

    expect(onVariantSelect).toHaveBeenCalledWith('witch');
  });

  it('offers the AI guide when a room chat is available, even without caller wiring', async () => {
    const listener = vi.fn<(request: AssistantBridgeAsk) => void>();
    const onClose = vi.fn();
    mountWerewolfAssistant(listener);
    await renderCard(<RoleCardSimple {...defaultProps} onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'AI 攻略' }));

    confirmAIGuide('狼人');

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({
      ask: { kind: 'roleIntro', roleId: 'wolf' },
      displayText: '狼人 攻略',
    });
  });

  it('asks about the presented identity when the role is disguised', async () => {
    const listener = vi.fn<(request: AssistantBridgeAsk) => void>();
    mountWerewolfAssistant(listener);
    await renderCard(<RoleCardSimple {...defaultProps} roleId="mirrorSeer" />);

    expect(screen.getByRole('heading', { level: 1, name: '预言家' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'AI 攻略' }));
    confirmAIGuide('预言家');

    expect(listener).toHaveBeenCalledWith({
      ask: { kind: 'roleIntro', roleId: 'seer' },
      displayText: '预言家 攻略',
    });
  });

  it.each([
    [false, 'seer', '预言家'],
    [true, 'mirrorSeer', '灯影预言家'],
  ] satisfies [boolean, RoleId, string][])(
    'asks about the card identity (showRealIdentity=%s)',
    async (showRealIdentity, expectedRoleId, expectedName) => {
      const listener = vi.fn<(request: AssistantBridgeAsk) => void>();
      mountWerewolfAssistant(listener);
      await renderCard(
        <RoleCardSimple
          {...defaultProps}
          roleId="mirrorSeer"
          showRealIdentity={showRealIdentity}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: 'AI 攻略' }));
      confirmAIGuide(expectedName);

      expect(listener).toHaveBeenCalledWith({
        ask: { kind: 'roleIntro', roleId: expectedRoleId },
        displayText: `${expectedName} 攻略`,
      });
    },
  );

  it('hides the AI guide when no room chat is mounted', async () => {
    await renderCard(<RoleCardSimple {...defaultProps} />);

    expect(screen.queryByRole('button', { name: 'AI 攻略' })).not.toBeInTheDocument();
  });
});
