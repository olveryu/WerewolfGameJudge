/**
 * Seat board scene gating: the scene layer mounts only while some visible seat has a resident
 * decoration, the game allows decorations, the user has not switched them off and the system
 * does not ask for reduced motion.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RoomSeatBoard } from '@/features/room/components/RoomSeatBoard';
import type { RoomSeatPlayer, RoomSeatViewModel } from '@/features/room/model/RoomSeatDataSource';
import type { RoomSeatBoardModel } from '@/features/room/model/RoomShellModel';
import { displaySettings } from '@/features/settings/displaySettings';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

vi.mock('@/utils/alertPresets', () => ({ showNoticeToast: vi.fn() }));

vi.mock('@/features/room/components/RoomSeatScene', () => ({
  RoomSeatSceneCanvas: () => <div data-testid="scene-canvas" />,
  RoomSeatResidents: ({ residents }: { residents: { flairId: string | null } }) => (
    <div data-testid="seat-residents">{residents.flairId}</div>
  ),
}));

function seat(index: number, player: Partial<RoomSeatPlayer> | null, decorationsEnabled = true) {
  return {
    seat: index,
    player:
      player === null
        ? null
        : {
            occupant: { kind: 'human', userId: `user-${index}` },
            displayName: `玩家${index + 1}`,
            isAnonymous: false,
            ...player,
          },
    isSelf: false,
    highlight: 'none',
    secondaryLabel: null,
    showReadyBadge: false,
    statusBadge: null,
    indicators: null,
    isStatusEmphasized: false,
    showLevel: false,
    decorationsEnabled,
  } satisfies RoomSeatViewModel;
}

function board(seats: readonly RoomSeatViewModel[]): RoomSeatBoardModel {
  return {
    source: { count: seats.length, revision: 1, getSeat: (index) => seats[index]! },
    emptySeatAction: seats.some((seat) => seat.isSelf) ? 'move' : 'take',
    visuallyDisabled: false,
    onSeatPress: () => {},
  };
}

function renderBoard(seats: readonly RoomSeatViewModel[]) {
  return render(<RoomSeatBoard model={board(seats)} arrangement="column" />, {
    wrapper: keyGroupWrapper(),
  });
}

describe('RoomSeatBoard scene layer', () => {
  beforeEach(() => {
    localStorage.clear();
    displaySettings.setSeatDecorationsEnabled(true);
  });

  it('dims the board while a command of the room runs', () => {
    const { container } = render(
      <RoomSeatBoard model={board([seat(0, {})])} arrangement="column" />,
      {
        wrapper: keyGroupWrapper({ inFlight: true, pendingKey: 'other-command' }),
      },
    );
    expect(container.querySelector('.seat-grid')).toHaveAttribute('data-disabled', 'true');
  });

  it('leaves the board lit while the room is idle', () => {
    const { container } = renderBoard([seat(0, {})]);
    expect(container.querySelector('.seat-grid')).toHaveAttribute('data-disabled', 'false');
  });

  it('offers to take an open seat while unseated', () => {
    renderBoard([seat(0, null)]);
    const openSeat = screen.getByTestId(TESTIDS.seatTilePressable(0));
    expect(openSeat).toHaveAccessibleName(/入座/);
    expect(openSeat).not.toHaveTextContent('入座');
    expect(openSeat.querySelector('svg')).toBeInTheDocument();
  });

  it.each(['column', 'split'] as const)(
    'keeps seat focus and labels as indicators change in %s',
    (arrangement) => {
      const player = seat(0, { displayName: '一位昵称很长的玩家' });
      const others = Array.from({ length: 4 }, (_, index) => seat(index + 1, {}));
      const view = render(
        <RoomSeatBoard model={board([player, ...others])} arrangement={arrangement} />,
        {
          wrapper: keyGroupWrapper(),
        },
      );
      const target = screen.getByTestId(TESTIDS.seatTilePressable(0));
      target.focus();
      const active: RoomSeatViewModel = {
        ...player,
        indicators: {
          markers: [{ key: 'leader', tone: 'lead', label: '组队者' }],
          selection: { kind: 'selected', label: '队员' },
          progressLabel: '已提交',
        },
      };
      view.rerender(<RoomSeatBoard model={board([active, ...others])} arrangement={arrangement} />);
      expect(target).toHaveFocus();
      expect(target).toHaveAccessibleName(/一位昵称很长的玩家.*组队者.*队员.*已提交/);
      expect(target).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTestId(TESTIDS.seatProgress(0))).toHaveTextContent(/^已提交$/);
      view.rerender(
        <RoomSeatBoard
          model={board([
            {
              ...player,
              indicators: {
                markers: [],
                selection: { kind: 'preselected', label: '预选' },
                progressLabel: null,
              },
            },
            ...others,
          ])}
          arrangement={arrangement}
        />,
      );
      expect(target).toHaveAccessibleName(/预选/);
      expect(screen.queryByTestId(TESTIDS.seatProgress(0))).toBeNull();
      view.rerender(
        <RoomSeatBoard
          model={board([
            { ...player, statusBadge: { tone: 'danger', label: '袭击5号' } },
            ...others,
          ])}
          arrangement={arrangement}
        />,
      );
      expect(target).toHaveFocus();
      expect(screen.getByTestId(TESTIDS.seatStatusBadge(0))).toHaveTextContent('袭击5号');
      expect(screen.queryByTestId(TESTIDS.seatProgress(0))).toBeNull();
    },
  );

  it('distinguishes a controlled bot from a red-ringed player without a warning', () => {
    renderBoard([
      {
        ...seat(0, { occupant: { kind: 'bot', seat: 0 } }),
        isSelf: true,
        highlight: 'controlled',
        statusBadge: { label: '袭击10号', tone: 'danger' },
      },
      { ...seat(1, {}), highlight: 'danger' },
    ]);
    const controlled = screen.getByTestId(TESTIDS.seatTile(0));
    expect(screen.queryByText('代控')).toBeNull();
    expect(controlled).toContainElement(screen.getByTestId(TESTIDS.mySeatBadge));
    expect(screen.queryByText('我')).toBeNull();
    expect(controlled).toContainElement(screen.getByText('袭击10号'));
    expect(screen.getByTestId(TESTIDS.seatTilePressable(0))).toHaveAccessibleName(
      /袭击10号，代控中/,
    );
    expect(screen.getByTestId(TESTIDS.seatTilePressable(1))).toHaveAccessibleName(/红框标记/);
  });

  it('identifies the host independently of the viewer and labels only open seats', () => {
    renderBoard([
      { ...seat(0, {}), isHost: true },
      { ...seat(1, {}), isSelf: true },
      seat(2, null),
      { ...seat(3, null), disabledReason: '座位已锁定' },
    ]);
    expect(screen.getByTestId(TESTIDS.seatTilePressable(0))).toHaveAccessibleName(/房主/);
    expect(screen.queryByText('主')).toBeNull();
    expect(screen.getByTestId(TESTIDS.mySeatBadge)).toHaveTextContent('2');
    expect(screen.getByTestId(TESTIDS.seatTilePressable(1))).toHaveAccessibleName(/我的座位/);
    expect(screen.queryByText('我')).toBeNull();
    const openSeat = screen.getByTestId(TESTIDS.seatTilePressable(2));
    expect(openSeat).not.toHaveTextContent('换座');
    expect(openSeat).toHaveAccessibleName(/换座/);
    expect(openSeat.querySelector('svg')).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.seatTilePressable(3)).querySelector('svg')).toBeNull();
    expect(screen.getByTestId(TESTIDS.seatTilePressable(3))).not.toHaveAccessibleName(/入座|换座/);
  });

  it('stays unloaded when no seated player has a resident decoration', () => {
    renderBoard([seat(0, {}), seat(1, { seatFlair: 'unknownFlair' }), seat(2, null)]);
    expect(screen.queryByTestId('scene-canvas')).toBeNull();
  });

  it('mounts the canvas and the seats that show a flair', async () => {
    renderBoard([seat(0, { seatFlair: 'fireRing' }), seat(1, {}), seat(2, null)]);
    expect(await screen.findByTestId('scene-canvas')).toBeInTheDocument();
    expect(screen.getAllByTestId('seat-residents').map((node) => node.textContent)).toEqual([
      'fireRing',
    ]);
  });

  it('marks only seats whose avatar frame the scene draws as framed', async () => {
    renderBoard([seat(0, { avatarFrame: 'ironForge' }), seat(1, { seatFlair: 'fireRing' })]);
    expect(await screen.findByTestId('scene-canvas')).toBeInTheDocument();
    expect(screen.getAllByTestId('seat-residents')).toHaveLength(2);
    expect(screen.getByTestId(TESTIDS.seatTilePressable(0))).toHaveAttribute('data-framed', 'true');
    expect(screen.getByTestId(TESTIDS.seatTilePressable(1))).toHaveAttribute(
      'data-framed',
      'false',
    );
  });

  it('mounts the scene for a pet or an entrance and stages only entrance avatars', async () => {
    renderBoard([
      seat(0, { seatPetId: 'tarot' }),
      seat(1, { seatAnimation: 'fadeRedEnter' }),
      seat(2, { seatPetId: 'random', seatAnimation: 'unknownEnter' }),
    ]);
    expect(await screen.findByTestId('scene-canvas')).toBeInTheDocument();
    expect(screen.getAllByTestId('seat-residents')).toHaveLength(2);
    const stages = document.querySelectorAll('.seat-avatar-stage');
    expect([...stages].map((stage) => stage.getAttribute('data-entrance'))).toEqual([
      'false',
      'true',
      'false',
    ]);
  });

  it('shows no resident decorations when the game or the user turns them off', () => {
    const { unmount } = renderBoard([seat(0, { seatFlair: 'fireRing' }, false)]);
    expect(screen.queryByTestId('scene-canvas')).toBeNull();
    unmount();

    displaySettings.setSeatDecorationsEnabled(false);
    renderBoard([seat(0, { seatFlair: 'fireRing' })]);
    expect(screen.queryByTestId('scene-canvas')).toBeNull();
  });

  it('shows no resident decorations under reduced motion', () => {
    const noPreference = window.matchMedia;
    const matchMedia = vi
      .spyOn(window, 'matchMedia')
      .mockImplementation((query) => ({ ...noPreference(query), matches: true }));
    renderBoard([seat(0, { seatFlair: 'fireRing' })]);
    expect(screen.queryByTestId('scene-canvas')).toBeNull();
    matchMedia.mockRestore();
  });

  it('places the lobby level badge on the avatar, separate from the name', () => {
    const onSeatPress = vi.fn();
    const seatWithLevel = seat(0, { level: 42 });
    const { getByTestId } = render(
      <RoomSeatBoard
        model={{ ...board([{ ...seatWithLevel, showLevel: true }]), onSeatPress }}
        arrangement="column"
      />,
      { wrapper: keyGroupWrapper() },
    );

    const button = getByTestId(TESTIDS.seatTilePressable(0));
    const levelBadge = screen.getByText('42').closest<HTMLElement>('.seat-level-badge');
    const nameRow = getByTestId(TESTIDS.seatNameRow(0));

    expect(button).toContainElement(levelBadge);
    expect(nameRow).not.toContainElement(levelBadge);
    expect(levelBadge).toHaveTextContent('Lv.42');
    expect(button).toHaveAccessibleName('1号座位 玩家1，等级 42');

    fireEvent.click(button);
    expect(onSeatPress).toHaveBeenCalledWith(0, undefined);
  });

  it('omits the level badge when the seat has a secondary label', () => {
    const seatWithLevel = seat(0, { level: 42 });

    renderBoard([{ ...seatWithLevel, showLevel: true, secondaryLabel: '预言家' }]);

    expect(screen.queryByText('42')).not.toBeInTheDocument();
  });

  it.each(['不能选择自己', '不能选择狼人阵营的玩家'])(
    'explains an unavailable seat on click and keyboard without selecting it: %s',
    async (reason) => {
      const user = userEvent.setup();
      const onSeatPress = vi.fn();
      const unavailableSeat = {
        ...seat(0, {}),
        isSelectionUnavailable: true,
        disabledReason: reason,
      };
      render(
        <RoomSeatBoard model={{ ...board([unavailableSeat]), onSeatPress }} arrangement="column" />,
        {
          wrapper: keyGroupWrapper(),
        },
      );

      const button = screen.getByTestId(TESTIDS.seatTilePressable(0));
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).toHaveAccessibleDescription(reason);
      expect(screen.getByTestId(TESTIDS.seatSelectionReason(0))).not.toBeVisible();
      expect(screen.queryByText('暂不可选')).not.toBeInTheDocument();
      await user.click(button);
      expect(showNoticeToast).toHaveBeenLastCalledWith('暂不可选', reason);
      vi.mocked(showNoticeToast).mockClear();
      await user.keyboard('{Enter}');
      expect(showNoticeToast).toHaveBeenCalledWith('暂不可选', reason);
      expect(onSeatPress).not.toHaveBeenCalled();
    },
  );
});
