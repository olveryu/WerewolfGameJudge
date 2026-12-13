/** RoomStageHud: chips, countdown, controlled-seat chip, and the roster sheet with bot takeover. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { RoomCapability } from '@/features/room/model/RoomCapabilities';
import type { RoomControlledSeatModel } from '@/features/room/model/RoomShellModel';
import type { RoomStageHudModel, RoomStageRosterModel } from '@/features/room/model/RoomStage';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';
import { TESTIDS } from '@/testids';

import { RoomStageHud, type RoomStageHudEntry } from '../RoomStageHud';

const ROSTER: RoomStageRosterModel = {
  chipLabel: '已完成 1/3',
  title: '作答进度',
  groupTitles: { acting: '正在画', pending: '作答中', done: '已完成' },
  actingSeat: null,
  pendingLabel: '作答中',
  isUrgent: false,
};

const SEATS = seatSource([
  seatViewModel(0, { isSelf: true, statusBadge: { label: '已完成', tone: 'success' } }),
  seatViewModel(1, { isBot: true }),
  seatViewModel(2, { isBot: true, statusBadge: { label: '已完成', tone: 'success' } }),
  seatViewModel(3, { player: null }),
  seatViewModel(4),
]);

function renderHud({
  hud = {},
  canTakeOverBots = { isAllowed: false, reason: null },
  controlledSeat = null,
  action,
}: {
  readonly hud?: Partial<RoomStageHudModel>;
  readonly canTakeOverBots?: RoomCapability<readonly [seat: number]>;
  readonly controlledSeat?: RoomControlledSeatModel | null;
  readonly action?: RoomStageHudEntry;
} = {}) {
  return render(
    <RoomStageHud
      hud={{ chips: [], roster: ROSTER, timer: null, secondaryChips: [], ...hud }}
      seats={SEATS}
      canTakeOverBots={canTakeOverBots}
      controlledSeat={controlledSeat}
      action={action}
    />,
  );
}

describe('RoomStageHud', () => {
  it('can keep the shared roster in the primary row while secondary controls wrap independently', () => {
    renderHud({
      hud: {
        rosterPlacement: 'primary',
        chips: [{ key: 'remaining', label: '剩余 7 张', detail: null, tone: 'accent' }],
        secondaryChips: [{ key: 'score', label: '我 0 分', detail: null, tone: 'neutral' }],
      },
      controlledSeat: { seat: 1, displayName: '玩家2', onRelease: vi.fn() },
    });
    expect(screen.getByTestId(TESTIDS.roomStageRosterChip).parentElement).toHaveClass(
      'room-stage-hud-row',
    );
    expect(screen.getByTestId(TESTIDS.roomStageHud)).toHaveTextContent('我 0 分');
  });
  it('renders the game chips in order with their detail', () => {
    renderHud({
      hud: {
        chips: [
          { key: 'round', label: '1/12 轮', detail: null, tone: 'neutral' },
          { key: 'word', label: 'P _ _', detail: '3 字', tone: 'accent' },
        ],
      },
    });
    const hud = screen.getByTestId(TESTIDS.roomStageHud);
    expect(hud).toHaveTextContent(/^1\/12 轮P _ _3 字已完成 1\/3$/);
  });

  it('keeps the countdown before the takeover chip and the secondary chips, which wrap first', () => {
    renderHud({
      hud: {
        chips: [{ key: 'round', label: '1/12 轮', detail: null, tone: 'neutral' }],
        timer: { label: '作画', remainingSeconds: 76, totalSeconds: 90 },
        secondaryChips: [{ key: 'score', label: '我 0 分', detail: null, tone: 'neutral' }],
      },
      controlledSeat: { seat: 1, displayName: '玩家2', onRelease: vi.fn() },
    });
    expect(screen.getByTestId(TESTIDS.roomStageHud)).toHaveTextContent(
      /^1\/12 轮1:16已完成 1\/3代 2 号退出我 0 分$/,
    );
  });

  it('draws a game-owned entry with the same chip as the roster entry and leaves the dialog to the game', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    renderHud({
      action: { label: '总排名', isOpen: false, onOpen },
    });

    const entry = screen.getByRole('button', { name: '总排名' });
    const roster = screen.getByTestId(TESTIDS.roomStageRosterChip);
    // Both are Pressables; the chip skin is the face inside each, and the two faces match.
    expect(entry.firstElementChild).toHaveClass('room-stage-chip', 'room-stage-entry-chip');
    expect(entry.firstElementChild?.className).toBe(roster.firstElementChild?.className);
    expect(entry).toHaveAttribute('aria-haspopup', 'dialog');
    expect(entry).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId(TESTIDS.roomStageHud)).toHaveAttribute('data-expanded');
    await user.click(entry);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('draws an entry icon only when the entry asks for one, with the roster entry unchanged', () => {
    const { unmount } = renderHud({
      action: { label: '总排名', icon: 'trophy-outline', isOpen: false, onOpen: vi.fn() },
    });
    const entry = screen.getByRole('button', { name: '总排名' });
    const roster = screen.getByTestId(TESTIDS.roomStageRosterChip);
    const icon = entry.querySelector('.room-stage-entry-icon');
    expect(icon).not.toBeNull();
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    // The Pressable's face is the chip; the icon leads it.
    expect(entry.firstElementChild?.firstElementChild).toBe(icon);
    expect(entry.firstElementChild).toHaveClass('room-stage-chip', 'room-stage-entry-chip');
    expect(entry.firstElementChild?.className).toBe(roster.firstElementChild?.className);
    expect(roster.querySelector('.room-stage-entry-icon')).toBeNull();

    unmount();
    renderHud({ action: { label: '总排名', isOpen: false, onOpen: vi.fn() } });
    const plain = screen.getByRole('button', { name: '总排名' });
    expect(plain.querySelector('.room-stage-entry-icon')).toBeNull();
    expect(plain.querySelectorAll('svg')).toHaveLength(1);
  });

  it('formats the countdown, turns red at ten seconds and draws the remaining share', () => {
    const { rerender } = renderHud({
      hud: { timer: { label: '作答', remainingSeconds: 76, totalSeconds: 152 } },
    });
    const timer = screen.getByTestId(TESTIDS.roomStageTimer);
    expect(timer).toHaveTextContent('1:16');
    expect(timer).toHaveAccessibleName('作答剩余 76 秒');
    expect(timer).not.toHaveAttribute('data-urgent');
    expect(document.querySelector('.room-stage-timer-bar-fill')).toHaveStyle({
      '--fill-ratio': '0.5',
    });

    rerender(
      <RoomStageHud
        hud={{
          chips: [],
          roster: null,
          timer: { label: '作答', remainingSeconds: 10, totalSeconds: 152 },
          secondaryChips: [],
        }}
        seats={SEATS}
        canTakeOverBots={{ isAllowed: false, reason: null }}
        controlledSeat={null}
      />,
    );
    expect(screen.getByTestId(TESTIDS.roomStageTimer)).toHaveAttribute('data-urgent');
  });

  it('reads 切换中 once the deadline has passed', () => {
    renderHud({ hud: { timer: { label: '作答', remainingSeconds: 0, totalSeconds: 152 } } });
    expect(screen.getByTestId(TESTIDS.roomStageTimer)).toHaveTextContent('切换中');
    expect(screen.getByTestId(TESTIDS.roomStageTimer)).toHaveAccessibleName('作答切换中');
  });

  it('reads 不限时 without a bar for an unlimited phase', () => {
    renderHud({ hud: { timer: { label: '作答', remainingSeconds: null, totalSeconds: null } } });
    expect(screen.getByTestId(TESTIDS.roomStageTimer)).toHaveTextContent('不限时');
    expect(document.querySelector('.room-stage-timer-bar')).toBeNull();
  });

  it('opens the roster grouped by status with tags for bots and the viewer', async () => {
    const user = userEvent.setup();
    renderHud();
    screen.getByTestId(TESTIDS.roomStageRosterChip).focus();
    await user.keyboard('{Enter}');

    const sheet = await screen.findByTestId(TESTIDS.roomStageRosterSheet);
    expect(within(sheet).getByRole('heading', { name: '作答中 · 2' })).toBeInTheDocument();
    expect(within(sheet).getByRole('heading', { name: '已完成 · 2' })).toBeInTheDocument();
    expect(within(sheet).queryByRole('heading', { name: /正在画/ })).not.toBeInTheDocument();
    expect(within(sheet).getByTestId(TESTIDS.roomStageRosterRow(0))).toHaveTextContent(
      '玩家1你已完成',
    );
    expect(within(sheet).getByTestId(TESTIDS.roomStageRosterRow(1))).toHaveTextContent(
      '玩家2机器人作答中',
    );
    expect(within(sheet).queryByTestId(TESTIDS.roomStageRosterRow(3))).not.toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: /接管/ })).not.toBeInTheDocument();
  });

  it('lets the host take over an unfinished bot from the roster and closes the sheet', async () => {
    const user = userEvent.setup();
    const execute = vi.fn();
    renderHud({ canTakeOverBots: { isAllowed: true, execute } });
    await user.click(screen.getByTestId(TESTIDS.roomStageRosterChip));

    const sheet = await screen.findByTestId(TESTIDS.roomStageRosterSheet);
    expect(within(sheet).queryByTestId(TESTIDS.roomStageTakeOverButton(2))).not.toBeInTheDocument();
    await user.click(within(sheet).getByTestId(TESTIDS.roomStageTakeOverButton(1)));

    expect(execute).toHaveBeenCalledWith(1);
    await waitFor(() =>
      expect(screen.queryByTestId(TESTIDS.roomStageRosterSheet)).not.toBeInTheDocument(),
    );
  });

  it('offers no takeover while a seat is already controlled and tags the controlled seat', async () => {
    const user = userEvent.setup();
    const onRelease = vi.fn();
    renderHud({
      canTakeOverBots: { isAllowed: true, execute: vi.fn() },
      controlledSeat: { seat: 1, displayName: '玩家2', onRelease },
    });

    const chip = screen.getByTestId(TESTIDS.controlledSeatBanner);
    expect(chip).toHaveAccessibleName('正在操控 2 号位（玩家2）');
    expect(chip).toHaveTextContent('代 2 号');
    await user.click(screen.getByTestId(TESTIDS.controlledSeatReleaseButton));
    expect(onRelease).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTestId(TESTIDS.roomStageRosterChip));
    const sheet = await screen.findByTestId(TESTIDS.roomStageRosterSheet);
    expect(within(sheet).getByTestId(TESTIDS.roomStageRosterRow(1))).toHaveTextContent('你在代');
    expect(within(sheet).queryByRole('button', { name: /^接管/ })).not.toBeInTheDocument();
  });

  it('marks the roster chip when a bot must be taken over soon', () => {
    renderHud({ hud: { roster: { ...ROSTER, isUrgent: true } } });
    const chip = screen.getByTestId(TESTIDS.roomStageRosterChip);
    expect(chip).toHaveAttribute('data-urgent');
    expect(chip).toHaveAccessibleName('已完成 1/3，有机器人等待接管');
  });
});
