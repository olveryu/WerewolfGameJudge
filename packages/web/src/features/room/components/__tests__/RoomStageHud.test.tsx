/** RoomStageHud: chips, countdown, controlled-seat chip, and the roster sheet with bot takeover. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { RoomCapability } from '@/features/room/model/RoomCapabilities';
import type { RoomControlledSeatModel } from '@/features/room/model/RoomShellModel';
import type {
  RoomStageHudModel,
  RoomStageRosterModel,
  RoomStageRosterSections,
} from '@/features/room/model/RoomStage';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';
import { mockRunningExit } from '@/test-utils/runningExit';
import { TESTIDS } from '@/testids';

import { RoomStageHud, type RoomStageHudEntry } from '../RoomStageHud';

const { info } = vi.hoisted(() => ({ info: vi.fn() }));
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  // Only info is observed; every other level still goes to the real logger.
  return {
    ...actual,
    log: { ...actual.log, extend: (module: string) => ({ ...actual.log.extend(module), info }) },
  };
});

const PROGRESS_SECTIONS = {
  kind: 'progress',
  groupTitles: { acting: '正在画', pending: '作答中', done: '已完成' },
  actingSeat: null,
} as const satisfies RoomStageRosterSections;

const ROSTER: RoomStageRosterModel = {
  chipLabel: '已完成 1/3',
  title: '作答进度',
  sections: PROGRESS_SECTIONS,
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
  seats = SEATS,
  canTakeOverBots = { isAllowed: false, reason: null },
  controlledSeat = null,
  action,
  onOpenProfile,
}: {
  readonly hud?: Partial<RoomStageHudModel>;
  readonly seats?: typeof SEATS;
  readonly canTakeOverBots?: RoomCapability<readonly [seat: number]>;
  readonly controlledSeat?: RoomControlledSeatModel | null;
  readonly action?: RoomStageHudEntry;
  readonly onOpenProfile?: (seat: number) => void;
} = {}) {
  return render(
    <RoomStageHud
      gameType="spotmatch"
      hud={{ chips: [], roster: ROSTER, timer: null, secondaryChips: [], ...hud }}
      seats={seats}
      canTakeOverBots={canTakeOverBots}
      controlledSeat={controlledSeat}
      action={action}
      onOpenProfile={onOpenProfile}
    />,
  );
}

describe('RoomStageHud', () => {
  it.each([
    [3, '3 秒后结算'],
    [0, '结算中…'],
  ] as const)(
    'replaces progress at %i seconds without losing roster access',
    async (settlementSeconds, text) => {
      const user = userEvent.setup();
      renderHud({ hud: { roster: { ...ROSTER, chipLabel: '已交 3/3', settlementSeconds } } });
      const chip = screen.getByTestId(TESTIDS.roomStageRosterChip);
      expect(chip).toHaveTextContent(text);
      expect(chip).toHaveAccessibleName(/查看作答进度/);
      expect(screen.queryByText('已交 3/3')).toBeNull();
      await user.click(chip);
      expect(await screen.findByText(ROSTER.title)).toBeInTheDocument();
      const sheet = within(screen.getByTestId(TESTIDS.roomStageRosterSheet));
      expect(sheet.getByRole('timer')).toHaveTextContent(text);
      expect(sheet.queryByText('已交 3/3')).toBeNull();
    },
  );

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
      'room-stage-hud-trail',
    );
    expect(screen.getByTestId(TESTIDS.roomStageHud)).toHaveTextContent('我 0 分');
  });

  it('ends the primary row with the controlled seat, the roster and the countdown', () => {
    renderHud({
      hud: {
        rosterPlacement: 'primary',
        chips: [{ key: 'round', label: '1/8 轮', detail: null, tone: 'accent' }],
        timer: { label: '作答', remainingSeconds: 76, totalSeconds: 90 },
      },
      controlledSeat: { seat: 1, displayName: '玩家2', onRelease: vi.fn() },
    });
    const trail = document.querySelector('.room-stage-hud-trail');
    expect(trail?.parentElement).toHaveClass('room-stage-hud-row');
    expect(Array.from(trail?.children ?? [], (child) => child.getAttribute('data-testid'))).toEqual(
      [TESTIDS.controlledSeatBanner, TESTIDS.roomStageRosterChip, TESTIDS.roomStageTimer],
    );
    expect(screen.getByTestId(TESTIDS.roomStageHud)).not.toHaveAttribute('data-expanded');
  });

  it('draws the primary roster as the people icon and the head count, named by the game', () => {
    renderHud({
      hud: { rosterPlacement: 'primary', roster: { ...ROSTER, chipLabel: '名单 4 人' } },
    });
    const chip = screen.getByTestId(TESTIDS.roomStageRosterChip);
    expect(chip).toHaveAccessibleName('名单 4 人');
    expect(chip).toHaveTextContent(/^4$/);
    expect(chip.querySelector('.room-stage-entry-icon')).not.toBeNull();
  });

  it('keeps the urgent mark outside the part the primary row drops first', () => {
    renderHud({ hud: { rosterPlacement: 'primary', roster: { ...ROSTER, isUrgent: true } } });
    const chip = screen.getByTestId(TESTIDS.roomStageRosterChip);
    const alert = chip.querySelector('.room-stage-roster-alert');
    expect(alert).toHaveTextContent('!');
    expect(alert?.closest('.room-stage-entry-tail')).toBeNull();
    expect(chip).toHaveAccessibleName('已完成 1/3，有机器人等待接管');
  });

  it('gives a chip with a compact form both forms hidden from assistive technology', () => {
    renderHud({
      hud: {
        chips: [
          {
            key: 'round',
            label: '1/8 轮',
            compact: { label: '1/8', spoken: '第 1 轮，共 8 轮' },
            detail: null,
            tone: 'accent',
          },
        ],
      },
    });
    const spoken = screen.getByText('第 1 轮，共 8 轮');
    expect(spoken).toHaveClass('visually-hidden');
    const chip = spoken.parentElement;
    expect(chip?.querySelector('[data-full]')).toHaveTextContent('1/8 轮');
    expect(chip?.querySelector('[data-full]')).toHaveAttribute('aria-hidden', 'true');
    expect(chip?.querySelector('[data-compact]')).toHaveTextContent(/^1\/8$/);
    expect(chip?.querySelector('[data-compact]')).toHaveAttribute('aria-hidden', 'true');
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

  it('opens a seated player’s profile from the roster only where the game asks for it', async () => {
    const user = userEvent.setup();
    const onOpenProfile = vi.fn();
    const plain = renderHud();
    await user.click(screen.getByTestId(TESTIDS.roomStageRosterChip));
    expect(await screen.findByRole('dialog', { name: '作答进度' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /资料/ })).not.toBeInTheDocument();
    plain.unmount();

    renderHud({ onOpenProfile });
    await user.click(screen.getByTestId(TESTIDS.roomStageRosterChip));
    const entry = await screen.findByTestId(TESTIDS.roomStageProfileButton(4));
    expect(entry).toHaveAccessibleName(/^查看 5 号位（.+）的资料$/);
    // The empty seat has no one to look up.
    expect(screen.queryByTestId(TESTIDS.roomStageProfileButton(3))).not.toBeInTheDocument();
    await user.click(entry);
    expect(onOpenProfile).toHaveBeenCalledExactlyOnceWith(4);
  });

  it('draws a game-owned entry with the same chip as the roster entry and leaves the dialog to the game', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    renderHud({
      action: { label: '总排名', isOpen: false, onOpen, placement: 'details' },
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
      action: {
        label: '总排名',
        icon: 'trophy-outline',
        isOpen: false,
        onOpen: vi.fn(),
        placement: 'details',
      },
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
    renderHud({
      action: { label: '总排名', isOpen: false, onOpen: vi.fn(), placement: 'details' },
    });
    const plain = screen.getByRole('button', { name: '总排名' });
    expect(plain.querySelector('.room-stage-entry-icon')).toBeNull();
    expect(plain.querySelectorAll('svg')).toHaveLength(1);
  });

  it('draws a primary entry on the first row before the timer, keeping the bar one row', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    renderHud({
      hud: {
        chips: [{ key: 'turn', label: '2/8 轮', detail: null, tone: 'neutral' }],
        roster: null,
        timer: { label: '本轮结算', remainingSeconds: 8, totalSeconds: 8 },
        secondaryChips: [],
      },
      action: { label: '总排名', icon: 'trophy', isOpen: false, onOpen, placement: 'primary' },
    });

    const hud = screen.getByTestId(TESTIDS.roomStageHud);
    const entry = screen.getByRole('button', { name: '总排名' });
    expect(hud).not.toHaveAttribute('data-expanded');
    expect(hud.querySelector('.room-stage-hud-details')).toBeNull();
    expect(entry.closest('.room-stage-hud-row')).not.toBeNull();
    expect(entry.firstElementChild).toHaveAttribute('data-variant', 'lead');
    // Reading order on the row: the entry, then the timer.
    expect(
      entry.compareDocumentPosition(screen.getByTestId(TESTIDS.roomStageTimer)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await user.click(entry);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('fails fast on a primary entry over a details row', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      renderHud({
        hud: {
          chips: [],
          roster: null,
          timer: null,
          secondaryChips: [{ key: 'score', label: '我 0 分', detail: null, tone: 'neutral' }],
        },
        action: { label: '总排名', isOpen: false, onOpen: vi.fn(), placement: 'primary' },
      }),
    ).toThrow('[FAIL-FAST] RoomStageHud(spotmatch): primary entry with details row');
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
        gameType="spotmatch"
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
    const title = within(sheet).getByRole('heading', { level: 1 });
    expect(sheet).toHaveAttribute('aria-labelledby', title.id);
    expect(sheet).not.toHaveAttribute('aria-label');
    expect(
      within(sheet).getByRole('heading', { level: 2, name: '作答中 · 2' }),
    ).toBeInTheDocument();
    expect(
      within(sheet).getByRole('heading', { level: 2, name: '已完成 · 2' }),
    ).toBeInTheDocument();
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

  it.each([undefined, 'quill'] as const)(
    'keeps team rows explicit with progress art %s',
    async (progressArt) => {
      renderHud({
        hud: {
          roster: {
            ...ROSTER,
            progressArt,
            sections: {
              kind: 'teams',
              teams: [
                { key: 'blue', title: '蓝队', tone: 'teamA', seats: [0, 1] },
                { key: 'purple', title: '紫队', tone: 'teamB', seats: [2, 4] },
              ],
            },
          },
        },
      });
      await userEvent.click(screen.getByTestId(TESTIDS.roomStageRosterChip));
      const self = within(await screen.findByTestId(TESTIDS.roomStageRosterRow(0)));
      const teammate = within(screen.getByTestId(TESTIDS.roomStageRosterRow(1)));
      expect(self.getByText('你')).toHaveClass('visually-hidden');
      expect(self.getByText('1')).toHaveAttribute('data-self', 'true');
      expect(self.getByText('已完成')).not.toHaveClass('visually-hidden');
      expect(teammate.getByText('作答中')).not.toHaveClass('visually-hidden');
    },
  );

  it.each([undefined, 'quill'] as const)(
    'keeps distinct seat details in the ledger with progress art %s',
    async (progressArt) => {
      renderHud({
        seats: seatSource([
          seatViewModel(0, { isSelf: true, statusBadge: { label: '已交', tone: 'success' } }),
          seatViewModel(1),
          seatViewModel(2, { statusBadge: { label: '已交（超时）', tone: 'success' } }),
        ]),
        hud: {
          roster: {
            ...ROSTER,
            progressArt,
            sections: {
              ...PROGRESS_SECTIONS,
              groupTitles: { ...PROGRESS_SECTIONS.groupTitles, pending: '还没交', done: '已交' },
              ledger: { pending: '作答中', done: '已交' },
            },
          },
        },
      });
      await userEvent.click(screen.getByTestId(TESTIDS.roomStageRosterChip));
      const self = within(await screen.findByTestId(TESTIDS.roomStageRosterRow(0)));
      expect(self.getByText('你')).toHaveClass('visually-hidden');
      expect(self.getByText('已交')).toHaveClass('visually-hidden');
      expect(self.getByText('1')).toHaveAttribute('data-self', 'true');
      const late = within(screen.getByTestId(TESTIDS.roomStageRosterRow(2)));
      expect(late.getByText('已交（超时）')).not.toHaveClass('visually-hidden');
      const pending = within(screen.getByTestId(TESTIDS.roomStageRosterRow(1)));
      expect(pending.getByText('作答中')).toHaveClass('visually-hidden');
    },
  );

  it('writes no status on the acting row, whose group heading names it', async () => {
    const user = userEvent.setup();
    renderHud({
      hud: { roster: { ...ROSTER, sections: { ...PROGRESS_SECTIONS, actingSeat: 4 } } },
    });
    await user.click(screen.getByTestId(TESTIDS.roomStageRosterChip));

    const sheet = await screen.findByTestId(TESTIDS.roomStageRosterSheet);
    expect(within(sheet).getByRole('heading', { name: '正在画 · 1' })).toBeInTheDocument();
    const actingRow = within(sheet).getByTestId(TESTIDS.roomStageRosterRow(4));
    expect(actingRow).toHaveTextContent(/玩家5$/);
    expect(actingRow.querySelector('.room-stage-roster-status')).toBeNull();
  });

  it('survives the acting seat being emptied while the closed roster still plays its exit', async () => {
    mockRunningExit();
    const user = userEvent.setup();
    const hud = (actingSeat: number, seats: typeof SEATS) => (
      <RoomStageHud
        gameType="spotmatch"
        hud={{
          chips: [],
          roster: { ...ROSTER, sections: { ...PROGRESS_SECTIONS, actingSeat } },
          timer: null,
          secondaryChips: [],
        }}
        seats={seats}
        canTakeOverBots={{ isAllowed: false, reason: null }}
        controlledSeat={null}
      />
    );
    const view = render(hud(4, SEATS));
    await user.click(screen.getByTestId(TESTIDS.roomStageRosterChip));
    const sheet = await screen.findByTestId(TESTIDS.roomStageRosterSheet);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(sheet).toHaveAttribute('data-state', 'closed'));
    // The presence reads the exit a frame after `open` clears.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(sheet).toBeInTheDocument();

    view.rerender(
      hud(1, seatSource([seatViewModel(0), seatViewModel(1), seatViewModel(4, { player: null })])),
    );
    expect(within(sheet).getByTestId(TESTIDS.roomStageRosterRow(1))).toBeInTheDocument();
    fireEvent.animationEnd(sheet, { animationName: 'app-dialog-slide-down' });
    await waitFor(() => expect(sheet).not.toBeInTheDocument());
    vi.restoreAllMocks();
  });

  it('plays the open roster’s exit when the game moves to a phase without one', async () => {
    mockRunningExit();
    const user = userEvent.setup();
    const hud = (roster: typeof ROSTER | null) => (
      <RoomStageHud
        gameType="drawguess"
        hud={{ chips: [], roster, timer: null, secondaryChips: [] }}
        seats={SEATS}
        canTakeOverBots={{ isAllowed: false, reason: null }}
        controlledSeat={null}
      />
    );
    const view = render(hud(ROSTER));
    await user.click(screen.getByTestId(TESTIDS.roomStageRosterChip));
    const sheet = await screen.findByTestId(TESTIDS.roomStageRosterSheet);

    view.rerender(hud(null));
    await waitFor(() => expect(sheet).toHaveAttribute('data-state', 'closed'));
    // The presence reads the exit a frame after `open` clears.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(sheet).toBeInTheDocument();
    fireEvent.animationEnd(sheet, { animationName: 'app-dialog-slide-down' });
    await waitFor(() => expect(sheet).not.toBeInTheDocument());
    vi.restoreAllMocks();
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

  it('sections the roster by team with team marks, takeover still decided per seat', async () => {
    const user = userEvent.setup();
    const execute = vi.fn();
    renderHud({
      hud: {
        roster: {
          ...ROSTER,
          sections: {
            kind: 'teams',
            teams: [
              { key: 'blue', title: '蓝队', tone: 'teamA', seats: [0, 2, 3] },
              { key: 'purple', title: '紫队', tone: 'teamB', seats: [1, 4] },
            ],
          },
        },
      },
      canTakeOverBots: { isAllowed: true, execute },
    });
    await user.click(screen.getByTestId(TESTIDS.roomStageRosterChip));

    const sheet = await screen.findByTestId(TESTIDS.roomStageRosterSheet);
    const blue = within(sheet).getByRole('heading', { name: '蓝队 · 2' });
    const purple = within(sheet).getByRole('heading', { name: '紫队 · 2' });
    expect(blue.querySelector('.room-stage-roster-swatch')).toHaveAttribute('data-tone', 'teamA');
    expect(purple.querySelector('.room-stage-roster-swatch')).toHaveAttribute('data-tone', 'teamB');
    // Seat 2 is a bot that has submitted; seat 1 is a bot still due.
    expect(within(sheet).queryByTestId(TESTIDS.roomStageTakeOverButton(2))).not.toBeInTheDocument();
    await user.click(within(sheet).getByTestId(TESTIDS.roomStageTakeOverButton(1)));
    expect(execute).toHaveBeenCalledWith(1);
  });

  it('marks the roster chip when a bot must be taken over soon', () => {
    renderHud({ hud: { roster: { ...ROSTER, isUrgent: true } } });
    const chip = screen.getByTestId(TESTIDS.roomStageRosterChip);
    expect(chip).toHaveAttribute('data-urgent');
    expect(chip).toHaveAccessibleName('已完成 1/3，有机器人等待接管');
  });
});

describe('RoomStageHud primary row fit', () => {
  /** The level from which the row and the context slot each fit; jsdom lays nothing out. */
  const fits = { row: 0, context: 0 };

  beforeEach(() => {
    info.mockClear();
    fits.row = 0;
    fits.context = 0;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      const from = this.classList.contains('room-stage-hud-row')
        ? fits.row
        : this.classList.contains('room-stage-hud-context')
          ? fits.context
          : 0;
      const level = Number(this.closest('.room-stage-hud-row')?.getAttribute('data-fit'));
      return level >= from ? 300 : 340;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const row = () => document.querySelector('.room-stage-hud-row');
  const primary = (label: string) => ({
    rosterPlacement: 'primary' as const,
    chips: [{ key: 'round', label, detail: null, tone: 'accent' as const }],
  });
  const nextFrame = () =>
    act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

  it('stops at the first level at which the row fits', () => {
    fits.row = 3;
    renderHud({ hud: primary('1/8 轮') });
    expect(row()).toHaveAttribute('data-fit', '3');
    expect(info).not.toHaveBeenCalled();
  });

  it('gives ground when only the context slot overflows', () => {
    fits.context = 2;
    renderHud({ hud: primary('1/8 轮') });
    expect(row()).toHaveAttribute('data-fit', '2');
  });

  it('does not measure outside the primary layout', () => {
    fits.row = 3;
    renderHud({ hud: { chips: primary('1/8 轮').chips } });
    expect(row()).not.toHaveAttribute('data-fit');
  });

  it('wraps at the last level and logs it once per bar', async () => {
    fits.row = 6;
    const { rerender } = renderHud({ hud: primary('1/8 轮') });
    expect(row()).toHaveAttribute('data-fit', '5');
    expect(info).toHaveBeenCalledOnce();
    expect(info).toHaveBeenCalledWith('row wrapped', {
      gameType: 'spotmatch',
      rowWidth: 300,
      contentWidth: 340,
    });

    rerender(
      <RoomStageHud
        gameType="spotmatch"
        hud={{ ...primary('2/8 轮'), roster: ROSTER, timer: null, secondaryChips: [] }}
        seats={SEATS}
        canTakeOverBots={{ isAllowed: false, reason: null }}
        controlledSeat={null}
      />,
    );
    await nextFrame();
    expect(row()).toHaveAttribute('data-fit', '5');
    expect(info).toHaveBeenCalledOnce();
  });

  it('measures again in the frame after the content changes', async () => {
    fits.row = 4;
    const { rerender } = renderHud({ hud: primary('1/8 轮') });
    expect(row()).toHaveAttribute('data-fit', '4');

    fits.row = 1;
    rerender(
      <RoomStageHud
        gameType="spotmatch"
        hud={{ ...primary('2/8 轮'), roster: ROSTER, timer: null, secondaryChips: [] }}
        seats={SEATS}
        canTakeOverBots={{ isAllowed: false, reason: null }}
        controlledSeat={null}
      />,
    );
    await waitFor(() => expect(row()).toHaveAttribute('data-fit', '1'));
  });
});
