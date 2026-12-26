import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { IonIcon } from '@/components/icons/IonIcon';
import { KeyGroupProvider } from '@/components/keyGroup';
import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight } from '@/components/keyPress';
import type { RolePortraitImage } from '@/components/RolePortrait';
import { keyGroupWrapper, testKeyGroup } from '@/test-utils/keyGroup';
import { roomMenuDangerSection } from '@/test-utils/roomMenu';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';
import { TESTIDS } from '@/testids';
import { alertStore, dismissAlert } from '@/utils/alert';
import { showNoticeToast } from '@/utils/alertPresets';

import { useRoomActionZone } from '../../hooks/useRoomActionZone';
import { ACTION_UNAVAILABLE_FALLBACK_REASON, type RoomKeyPress } from '../../model/RoomAction';
import type { RoomActionZoneModel, RoomZoneKey } from '../../model/RoomActionZone';
import type { RoomMenuModel, RoomMenuRow } from '../../model/RoomMenu';
import { RoomActionZone, ZONE_CONFIRM_ARM_DELAY_MS } from '../RoomActionZone';
import { RoomMenuSheet } from '../RoomMenuSheet';

vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showNoticeToast: vi.fn(),
}));

const press = vi.fn();
const ready: RoomKeyPress = { kind: 'open', onPress: press };

function zoneKey(label: string, extra: Partial<RoomZoneKey> = {}): RoomZoneKey {
  return {
    id: `player:${label}`,
    label,
    role: 'primary',
    press: ready,
    opensDialog: false,
    confirmation: null,
    testID: undefined,
    ...extra,
  };
}

function choices(
  keys: readonly RoomZoneKey[],
  seatHint: string | null = null,
): Extract<RoomActionZoneModel, { readonly kind: 'choices' }> {
  return {
    kind: 'choices',
    lookups: [],
    seatHint,
    sections: [
      {
        owner: 'player',
        title: '女巫行动',
        portrait: null,
        message: null,
        note: null,
        keys,
      },
    ],
  };
}

/** The zone as the shell mounts it: the projected model through the zone's own state, under the
 * room's key group (frozen at `flight`). */
function Zone({
  model,
  task,
  flight = IDLE_KEY_GROUP_FLIGHT,
}: {
  readonly model: RoomActionZoneModel;
  readonly task?: { scope: string; ready: boolean; report: () => void };
  readonly flight?: KeyGroupFlight;
}) {
  const group = testKeyGroup(flight);
  const tasks = task
    ? [
        {
          ...task,
          entry: 'zone' as const,
          zoneIds: ['player:推进'],
          canSelect: task.ready,
          commands: [],
          begin: () => task.scope,
          isCurrent: () => true,
          canView: true,
          isViewCurrent: () => true,
        },
      ]
    : [];
  const { zone, pressKey } = useRoomActionZone(model, group, tasks);
  return (
    <KeyGroupProvider group={group}>
      <RoomActionZone
        tasks={tasks}
        seats={seatSource([seatViewModel(0), seatViewModel(1, { isBot: true }), seatViewModel(2)])}
        zone={zone}
        onKeyPress={pressKey}
        placement="dock"
      />
    </KeyGroupProvider>
  );
}

describe('RoomActionZone', () => {
  beforeEach(() => {
    press.mockReset();
    vi.mocked(showNoticeToast).mockReset();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders nothing while the game asks nothing of the viewer', () => {
    const report = vi.fn();
    const { container } = render(
      <Zone model={{ kind: 'absent' }} task={{ scope: 'hidden', ready: true, report }} />,
    );
    expect(container).toBeEmptyDOMElement();
    expect(report).not.toHaveBeenCalled();
  });

  it('keeps the step and seat hint without a redundant turn label above the keys, and runs a key at once', () => {
    render(<Zone model={choices([zoneKey('对3号用解药')], '点座位用毒药，或选择下方操作')} />);
    expect(screen.queryByText('轮到你')).toBeNull();
    expect(screen.getByRole('heading', { name: '女巫行动' })).toBeInTheDocument();
    expect(screen.getByText('点座位用毒药，或选择下方操作')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '对3号用解药' }));
    expect(press).toHaveBeenCalledOnce();
  });

  it('shows attack facts and restrictions without any illustration or portrait', () => {
    const model = choices([zoneKey('不用技能')], '点选座位使用毒药');
    render(
      <Zone
        model={{
          ...model,
          sections: model.sections.map((section) => ({
            ...section,
            guidance: {
              detail: '本局不可自救',
              subject: { seat: 2, label: '今晚遇袭', reason: '不可救' },
            },
          })),
        }}
      />,
    );
    expect(screen.getByText('本局不可自救')).toBeVisible();
    expect(screen.getByText('点选座位使用毒药')).toBeVisible();
    expect(screen.getByText('今晚遇袭').parentElement).toHaveTextContent('3号玩家3不可救');
  });

  it('lays a step out in rows: the primary key alone, the rest in pairs, an odd last key full', () => {
    render(
      <Zone
        model={choices([
          zoneKey('不用技能', { role: 'secondary' }),
          zoneKey('对3号用解药'),
          zoneKey('跳过', { role: 'secondary' }),
          zoneKey('结束', { role: 'secondary' }),
        ])}
      />,
    );
    const rows = Array.from(document.querySelectorAll('.room-zone-section .room-zone-row')).map(
      (row) => Array.from(row.querySelectorAll('button')).map((button) => button.textContent),
    );
    expect(rows).toEqual([['对3号用解药'], ['不用技能', '跳过'], ['结束']]);
  });

  it('shows the lookup bar below the step as the model orders it, also during an interaction', () => {
    const lookups = [
      {
        ...zoneKey('查看身份', { role: 'secondary' }),
        slot: 'identity' as const,
        icon: 'eye-outline' as const,
        accessibleLabel: null,
      },
      {
        ...zoneKey('本局复盘', { role: 'secondary' }),
        slot: 'review' as const,
        icon: 'document-text-outline' as const,
        accessibleLabel: null,
      },
    ];
    const { rerender } = render(<Zone model={{ ...choices([zoneKey('选择投票')]), lookups }} />);
    const bar = screen.getByTestId(TESTIDS.roomActionZoneLookups);
    expect(Array.from(bar.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      '查看身份',
      '本局复盘',
    ]);
    fireEvent.click(screen.getByRole('button', { name: '查看身份' }));
    expect(press).toHaveBeenCalledOnce();
    rerender(
      <Zone
        model={{
          kind: 'interaction',
          interaction: {
            kind: 'notice',
            portrait: null,
            isResult: true,
            title: '查验结果',
            text: '3号是好人',
            acknowledgeKey: { onClick: vi.fn() },
          },
          lookups,
        }}
      />,
    );
    expect(screen.getByTestId(TESTIDS.roomActionZoneLookups)).toBeInTheDocument();
  });

  it('answers a press on an unavailable key with its reason in a notice, not under the key', () => {
    render(
      <Zone
        model={choices([
          zoneKey('开始游戏', { press: { kind: 'blocked', reason: '3/12 位玩家已查看角色' } }),
          zoneKey('结束发言', { press: { kind: 'blocked', reason: null } }),
        ])}
      />,
    );
    const start = screen.getByRole('button', { name: '开始游戏' });
    expect(start).toHaveAttribute('aria-disabled', 'true');
    expect(start).toHaveAccessibleDescription('3/12 位玩家已查看角色');
    expect(screen.getByText('3/12 位玩家已查看角色')).toHaveClass('visually-hidden');
    fireEvent.click(start);
    expect(showNoticeToast).toHaveBeenLastCalledWith('暂不可操作', '3/12 位玩家已查看角色');
    fireEvent.click(screen.getByRole('button', { name: '结束发言' }));
    expect(showNoticeToast).toHaveBeenLastCalledWith('暂不可操作', '当前暂不可用');
    expect(press).not.toHaveBeenCalled();
  });

  it('shows the declared scene only while its inline question is open', () => {
    const scene = {
      drawing: 'claw',
      context: '竞选 · 结束',
      landscape: 'sky.webp',
      emblem: 'badge.svg',
      consequence: { lead: '确认后，', emphasis: '竞选立即结束。' },
    } as const;
    const confirmation = { title: '结束？', body: '确认后，竞选立即结束。', scene };
    render(<Zone model={choices([zoneKey('结束', { confirmation })])} />);
    fireEvent.click(screen.getByRole('button', { name: '结束' }));
    expect(screen.getByText(scene.context)).toBeVisible();
    expect(screen.getByRole('heading', { name: '结束？' })).toBeVisible();
    const hint = screen.getByTestId(TESTIDS.roomActionZonePromptMessage);
    expect(hint.textContent).toBe(confirmation.body);
    expect(hint.querySelector('strong')).toHaveTextContent(scene.consequence.emphasis);
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(screen.queryByText(scene.context)).toBeNull();
    expect(press).not.toHaveBeenCalled();
  });

  it('asks a declared confirmation in place and ignores the confirm key until it is armed', () => {
    render(
      <Zone
        model={choices([
          zoneKey('分配角色', { confirmation: { title: '分配角色？', body: '将发放身份' } }),
        ])}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '分配角色' }));
    expect(alertStore.getSnapshot()).toBeNull();
    expect(screen.getByRole('heading', { name: '分配角色？' })).toBeInTheDocument();
    expect(screen.getByText('将发放身份')).toBeInTheDocument();
    const confirm = screen.getByRole('button', { name: '确定' });
    expect(confirm).toHaveFocus();
    fireEvent.click(confirm);
    expect(press).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(ZONE_CONFIRM_ARM_DELAY_MS);
    });
    fireEvent.click(confirm);
    expect(press).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: '分配角色' })).toBeInTheDocument();
  });

  it('rearms a same-key question in a new decision and records only the first guarded tap', () => {
    const report = vi.fn();
    const model = choices([zoneKey('推进', { confirmation: { title: '推进？' } })]);
    const { rerender } = render(
      <Zone model={model} task={{ scope: 'first', ready: true, report }} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '推进' }));
    act(() => {
      vi.advanceTimersByTime(ZONE_CONFIRM_ARM_DELAY_MS);
    });
    rerender(<Zone model={model} task={{ scope: 'runoff', ready: true, report }} />);
    expect(screen.queryByRole('button', { name: '确定' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '推进' }));
    const answer = screen.getByRole('button', { name: '确定' });
    act(() => {
      vi.advanceTimersByTime(ZONE_CONFIRM_ARM_DELAY_MS - 1);
    });
    fireEvent.click(answer);
    fireEvent.click(answer);
    expect(press).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    fireEvent.click(answer);
    expect(press).toHaveBeenCalledOnce();
    expect(report.mock.calls.flat()).toEqual([
      'mounted',
      'confirm',
      'armed',
      'mounted',
      'confirm',
      'guarded',
      'armed',
      'mounted',
    ]);
  });

  it('returns to the choices on cancel and names a destructive confirm key after its action', () => {
    render(
      <Zone
        model={choices([
          zoneKey('重新开始', {
            role: 'danger-entry',
            confirmation: { title: '重新开始？', tone: 'danger' },
          }),
        ])}
      />,
    );
    // The destructive key is only the entry, outlined; the filled red key is the confirm key.
    expect(screen.getByRole('button', { name: '重新开始' })).toHaveAttribute(
      'data-variant',
      'danger-outline',
    );
    fireEvent.click(screen.getByRole('button', { name: '重新开始' }));
    expect(screen.getByTestId(TESTIDS.roomActionZoneConfirm)).toHaveAttribute(
      'data-variant',
      'danger',
    );
    expect(screen.getByRole('heading', { name: '重新开始？' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(screen.queryByRole('heading', { name: '重新开始？' })).toBeNull();
    expect(press).not.toHaveBeenCalled();
  });

  it('drops a confirmation whose key left the zone', () => {
    const confirming = choices([zoneKey('分配角色', { confirmation: { title: '分配角色？' } })]);
    const { rerender } = render(<Zone model={confirming} />);
    fireEvent.click(screen.getByRole('button', { name: '分配角色' }));
    rerender(<Zone model={choices([zoneKey('开始游戏')])} />);
    expect(screen.queryByRole('heading', { name: '分配角色？' })).toBeNull();
    expect(screen.getByRole('button', { name: '开始游戏' })).toBeInTheDocument();
  });

  it('only names disclosed seats and does not turn an ambiguous pair into an identity assignment', () => {
    render(
      <Zone
        model={{
          kind: 'interaction',
          lookups: [],
          interaction: {
            kind: 'notice',
            portrait: null,
            title: '视野',
            text: '候选',
            isResult: false,
            illustration: { drawing: 'eye', uncertainPair: true },
            recognition: { notice: '候选', people: [{ seat: 1 }, { seat: 2 }] },
            acknowledgeKey: { onClick: press },
          },
        }}
      />,
    );
    const list = screen.getByRole('list');
    expect(within(list).getByLabelText('2号')).toBeVisible();
    expect(within(list).getByLabelText('3号')).toBeVisible();
    expect(list).toHaveTextContent('机器人');
    expect(list).toHaveTextContent('玩家3');
    expect(list).not.toHaveTextContent(/玩家1|玩家2|梅林|莫甘娜/);
    expect(press).not.toHaveBeenCalled();
  });

  it('shows a private notice with its one acknowledgement key', () => {
    const acknowledge = vi.fn();
    render(
      <Zone
        model={{
          kind: 'interaction',
          lookups: [],
          interaction: {
            kind: 'notice',
            portrait: null,
            isResult: true,
            title: '查验结果',
            text: '5号是好人',
            acknowledgeKey: { onClick: acknowledge },
          },
        }}
      />,
    );
    expect(screen.getByRole('heading', { name: '查验结果' })).toBeVisible();
    expect(screen.getByTestId(TESTIDS.roomActionZonePromptMessage)).toHaveTextContent('5号是好人');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(acknowledge).toHaveBeenCalledOnce();
  });

  it('keeps a notice’s key focused and unpressable while its own acknowledgement runs', () => {
    const acknowledge = vi.fn();
    render(
      <Zone
        model={{
          kind: 'interaction',
          lookups: [],
          interaction: {
            kind: 'notice',
            portrait: null,
            isResult: true,
            title: '查验结果',
            text: '5号是好人',
            acknowledgeKey: {
              submit: { key: 'acknowledge', label: '知道了', action: acknowledge },
            },
          },
        }}
        flight={{ inFlight: true, pendingKey: 'acknowledge' }}
      />,
    );
    const key = screen.getByRole('button', { name: '知道了' });
    key.focus();
    expect(key).toHaveAttribute('aria-busy', 'true');
    expect(key).toHaveAttribute('aria-disabled', 'true');
    expect(key).not.toBeDisabled();
    fireEvent.click(key);
    expect(acknowledge).not.toHaveBeenCalled();
    expect(key).toHaveFocus();
  });

  it('freezes a confirm’s cancel and swallows its confirm while that command runs', () => {
    const cancel = vi.fn();
    const confirm = vi.fn();
    render(
      <Zone
        model={{
          kind: 'interaction',
          lookups: [],
          interaction: {
            kind: 'confirm',
            portrait: null,
            context: '刺杀',
            title: '指认5号为梅林？',
            body: null,
            tone: 'default',
            confirmLabel: '确认指认',
            confirmKey: { submit: { key: 'assassinate', label: '确认指认', action: confirm } },
            onCancel: cancel,
          },
        }}
        flight={{ inFlight: true, pendingKey: 'assassinate' }}
      />,
    );
    const confirmKey = screen.getByRole('button', { name: '确认指认' });
    expect(confirmKey).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(confirmKey);
    fireEvent.click(confirmKey);
    expect(confirm).not.toHaveBeenCalled();
    // Cancel drops the question the command answers: it sits in the question's DraftFieldset and
    // freezes with it while a command runs. A browser sends no press to a control a disabled
    // fieldset disables (`:disabled`), so the native state is the whole guarantee.
    const cancelKey = screen.getByRole('button', { name: '取消' });
    expect(screen.getByRole('group', { name: '指认5号为梅林？' })).toBeDisabled();
    expect(cancelKey.matches(':disabled')).toBe(true);
  });

  it('keeps a confirm’s cancel pressable while no command runs', () => {
    const cancel = vi.fn();
    render(
      <Zone
        model={{
          kind: 'interaction',
          lookups: [],
          interaction: {
            kind: 'confirm',
            portrait: null,
            context: '刺杀',
            title: '指认5号为梅林？',
            body: null,
            tone: 'default',
            confirmLabel: '确认指认',
            confirmKey: { submit: { key: 'assassinate', label: '确认指认', action: vi.fn() } },
            onCancel: cancel,
          },
        }}
        flight={IDLE_KEY_GROUP_FLIGHT}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('keeps the confirm key of a variable pick unavailable below the minimum', () => {
    const confirm = vi.fn();
    render(
      <Zone
        model={{
          kind: 'interaction',
          lookups: [],
          interaction: {
            kind: 'selecting',
            portrait: null,
            context: '吹笛者行动',
            title: '已选 0 人，最多 2 人',
            confirmLabel: '确认催眠',
            canConfirm: false,
            onConfirm: confirm,
            onCancel: null,
          },
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '确认催眠' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '取消' })).toBeNull();
  });
});

function menuRow(label: string, extra: Partial<RoomMenuRow> = {}): RoomMenuRow {
  return {
    id: label,
    label,
    icon: 'book-outline',
    press: ready,
    opensDialog: false,
    confirmation: null,
    testID: undefined,
    ...extra,
  };
}

function menu(rows: readonly RoomMenuRow[]): RoomMenuModel {
  return { sections: [{ id: 'host', title: '主持', groups: [{ title: null, rows }] }] };
}

describe('RoomActionZone step portrait', () => {
  const SEER: RolePortraitImage = { gameType: 'werewolf', roleId: 'seer', url: '/art/seer.webp' };

  function playerSection(portrait: RolePortraitImage | null): RoomActionZoneModel {
    return {
      kind: 'choices',
      lookups: [],
      seatHint: '点座位查验',
      sections: [
        {
          owner: 'player',
          title: '预言家行动',
          portrait,
          message: null,
          note: null,
          keys: [],
        },
      ],
    };
  }

  /** The heading row: the text block first, the portrait last, in reading order. */
  function headOf(container: HTMLElement): HTMLElement {
    const head = container.querySelector<HTMLElement>('.room-zone-head');
    if (head === null) throw new Error('Expected a step heading row');
    return head;
  }

  function expectPortraitAtRowEnd(container: HTMLElement, motion: string) {
    const head = headOf(container);
    expect(head).toHaveAttribute('data-motion', motion);
    const [text, slot] = Array.from(head.children);
    expect(text).toHaveClass('room-zone-head-text');
    expect(slot).toHaveClass('room-zone-portrait-slot');
    expect(slot?.querySelector('img.role-portrait')).toHaveAttribute('src', SEER.url);
    expect(slot?.querySelector('img')).toHaveAttribute('data-size', 'lg');
  }

  it('ends the player section’s heading row with the step portrait', () => {
    const { container } = render(<Zone model={playerSection(SEER)} />);
    expectPortraitAtRowEnd(container, 'enter');
    expect(screen.getByRole('heading', { name: '预言家行动' })).toBeInTheDocument();
  });

  it('ends a confirm’s heading row with the portrait, and marks it while submitting', () => {
    const confirm = (): RoomActionZoneModel => ({
      kind: 'interaction',
      lookups: [],
      interaction: {
        kind: 'confirm',
        portrait: SEER,
        context: '预言家行动',
        title: '查验5号？',
        body: null,
        tone: 'default',
        confirmLabel: '确认查验',
        confirmKey: { submit: { key: 'seer-check', label: '确认查验', action: vi.fn() } },
        onCancel: vi.fn(),
      },
    });
    const { container, rerender } = render(<Zone model={confirm()} />);
    expectPortraitAtRowEnd(container, 'enter');
    rerender(<Zone model={confirm()} flight={{ inFlight: true, pendingKey: 'seer-check' }} />);
    expectPortraitAtRowEnd(container, 'submitting');
  });

  it('lands a submitted result on its own text, and enters view content plainly', () => {
    const notice = (isResult: boolean): RoomActionZoneModel => ({
      kind: 'interaction',
      lookups: [],
      interaction: {
        kind: 'notice',
        portrait: SEER,
        isResult,
        title: '查验结果',
        text: '5号是好人',
        acknowledgeKey: { onClick: vi.fn() },
      },
    });
    const result = render(<Zone model={notice(true)} />);
    expectPortraitAtRowEnd(result.container, 'result');
    expect(headOf(result.container)).toContainElement(
      screen.getByTestId(TESTIDS.roomActionZonePromptMessage),
    );
    result.unmount();
    const view = render(<Zone model={notice(false)} />);
    expectPortraitAtRowEnd(view.container, 'enter');
  });

  it('ends a variable pick’s heading row with the portrait', () => {
    const { container } = render(
      <Zone
        model={{
          kind: 'interaction',
          lookups: [],
          interaction: {
            kind: 'selecting',
            portrait: SEER,
            context: '吹笛者行动',
            title: '已选 1 人，最多 2 人',
            confirmLabel: '确认催眠',
            canConfirm: true,
            onConfirm: vi.fn(),
            onCancel: vi.fn(),
          },
        }}
      />,
    );
    expectPortraitAtRowEnd(container, 'enter');
  });

  it('draws no portrait on the host’s section', () => {
    const { container } = render(
      <Zone
        model={{
          kind: 'choices',
          lookups: [],
          seatHint: null,
          sections: [
            {
              owner: 'host',
              title: null,
              portrait: null,
              message: '昨夜信息',
              note: null,
              keys: [zoneKey('公布')],
            },
          ],
        }}
      />,
    );
    expect(container.querySelector('.room-zone-head')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });

  it('keeps the same step heading when the portrait is absent', () => {
    const { container } = render(<Zone model={playerSection(null)} />);
    const title = screen.getByRole('heading', { name: '预言家行动' });
    expect(container.querySelector('.room-zone-head')).toContainElement(title);
    expect(container.querySelector('img.role-portrait')).toBeNull();
  });

  it('asks a host key’s confirmation at night without the step’s portrait', () => {
    render(
      <Zone
        model={{
          kind: 'choices',
          lookups: [],
          seatHint: null,
          sections: [
            {
              owner: 'player',
              title: '预言家行动',
              portrait: SEER,
              message: null,
              note: null,
              keys: [],
            },
            {
              owner: 'host',
              title: null,
              portrait: null,
              message: null,
              note: null,
              keys: [zoneKey('重新播报', { confirmation: { title: '重新播报？' } })],
            },
          ],
        }}
      />,
    );
    expect(document.querySelectorAll('img.role-portrait')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '重新播报' }));
    expect(screen.getByRole('heading', { name: '重新播报？' })).toBeInTheDocument();
    expect(document.querySelector('.room-zone-head')).toContainElement(
      screen.getByRole('heading', { name: '重新播报？' }),
    );
    expect(document.querySelector('img.role-portrait')).toBeNull();
  });
});

describe('RoomMenuSheet', () => {
  beforeEach(() => {
    press.mockReset();
  });

  afterEach(() => {
    const alert = alertStore.getSnapshot();
    if (alert !== null) dismissAlert(alert.generation);
  });

  it('closes, then runs the row; a row that declares a confirmation asks in a dialog first', () => {
    const close = vi.fn();
    render(
      <RoomMenuSheet
        open
        onClose={close}
        menu={menu([
          menuRow('音乐设置'),
          menuRow('重新开始', {
            confirmation: { title: '重新开始？', body: '中止本局', tone: 'danger' },
          }),
        ])}
      />,
      { wrapper: keyGroupWrapper() },
    );
    fireEvent.click(screen.getByRole('button', { name: '音乐设置' }));
    expect(close).toHaveBeenCalledOnce();
    expect(press).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: '重新开始' }));
    expect(press).toHaveBeenCalledOnce();
    expect(alertStore.getSnapshot()).toMatchObject({ title: '重新开始？', message: '中止本局' });
  });

  it('keeps an unavailable row with its reason and does not close for it', () => {
    const close = vi.fn();
    render(
      <RoomMenuSheet
        open
        onClose={close}
        menu={menu([
          menuRow('重新开始', { press: { kind: 'blocked', reason: '语音播报中，请稍候' } }),
        ])}
      />,
      { wrapper: keyGroupWrapper() },
    );
    // Named by its label alone; the reason drawn inside the tile is its description, read once.
    const row = screen.getByRole('button', { name: '重新开始' });
    expect(row).toHaveAccessibleName('重新开始');
    expect(row).toHaveAccessibleDescription('语音播报中，请稍候');
    // Focusable with its reason (aria-disabled), never natively disabled.
    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(row).not.toBeDisabled();
    row.focus();
    expect(row).toHaveFocus();
    fireEvent.click(row);
    expect(close).not.toHaveBeenCalled();
    expect(press).not.toHaveBeenCalled();
  });

  it('gives an unavailable row without a reason of its own the fallback reason', () => {
    render(
      <RoomMenuSheet
        open
        onClose={vi.fn()}
        menu={menu([menuRow('重新开始', { press: { kind: 'blocked', reason: null } })])}
      />,
      { wrapper: keyGroupWrapper() },
    );
    expect(screen.getByRole('button', { name: '重新开始' })).toHaveAccessibleDescription(
      ACTION_UNAVAILABLE_FALLBACK_REASON,
    );
  });

  it('opens the untitled sheet at h2 with plain sections, never region landmarks', () => {
    render(
      <RoomMenuSheet
        open
        onClose={vi.fn()}
        menu={{
          sections: [
            { id: 'manual', title: '手册', groups: [{ title: null, rows: [menuRow('玩法')] }] },
            {
              id: 'host',
              title: '主持',
              groups: [
                { title: null, rows: [menuRow('房间设置')] },
                { title: '座位', rows: [menuRow('踢出玩家')] },
              ],
            },
            { id: 'danger', title: null, groups: [{ title: null, rows: [menuRow('离开')] }] },
          ],
        }}
      />,
      { wrapper: keyGroupWrapper() },
    );
    // A heading gives each section its structure; a named section would be a `region` landmark.
    expect(screen.queryAllByRole('region')).toHaveLength(0);
    for (const title of ['手册', '主持']) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toHaveAttribute(
        'data-tier',
        'group',
      );
    }
    // A group's title follows its section's at the next level, drawn at the sub-group tier.
    expect(screen.getByRole('heading', { level: 3, name: '座位' })).toHaveAttribute(
      'data-tier',
      'subgroup',
    );
  });

  it('heads a titled danger group at the level of the section headings', () => {
    render(
      <RoomMenuSheet
        open
        onClose={vi.fn()}
        menu={{
          sections: [
            { id: 'host', title: '主持', groups: [{ title: null, rows: [menuRow('房间设置')] }] },
            {
              id: 'danger',
              title: null,
              groups: [
                { title: null, rows: [menuRow('离开')] },
                { title: '座位管理', rows: [menuRow('清空座位')] },
              ],
            },
          ],
        }}
      />,
      { wrapper: keyGroupWrapper() },
    );
    // The danger section has no heading: its group title must not read as a sub-group of 主持.
    const danger = roomMenuDangerSection(within(document.body), '清空座位');
    expect(within(danger).getByRole('heading', { level: 2, name: '座位管理' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '危险操作' })).toBe(danger);
    expect(screen.getByRole('heading', { level: 2, name: '主持' })).toBeInTheDocument();
  });

  it('tints a tile by its section and greys it while locked', () => {
    const medallion = (name: string) =>
      screen.getByRole('button', { name: new RegExp(name) }).querySelector('.icon-medallion');
    render(
      <RoomMenuSheet
        open
        onClose={vi.fn()}
        menu={{
          sections: [
            { id: 'round', title: '本局', groups: [{ title: null, rows: [menuRow('我来建议')] }] },
            { id: 'manual', title: '手册', groups: [{ title: null, rows: [menuRow('玩法')] }] },
            { id: 'room', title: '房间', groups: [{ title: null, rows: [menuRow('分享房间')] }] },
            {
              id: 'host',
              title: '主持',
              groups: [
                {
                  title: null,
                  rows: [
                    menuRow('房间设置'),
                    menuRow('音乐设置', {
                      press: { kind: 'blocked', reason: '语音播报中，请稍候' },
                    }),
                  ],
                },
              ],
            },
          ],
        }}
      />,
      { wrapper: keyGroupWrapper() },
    );
    expect(medallion('我来建议')).toHaveAttribute('data-tone', 'category-round');
    expect(medallion('玩法')).toHaveAttribute('data-tone', 'primary');
    expect(medallion('分享房间')).toHaveAttribute('data-tone', 'primary');
    expect(medallion('房间设置')).toHaveAttribute('data-tone', 'category-host');
    expect(medallion('音乐设置')).toHaveAttribute('data-tone', 'muted');
    // A locked tile reads as unavailable and shows the lock in place of its own icon.
    const face = (name: string) =>
      screen.getByRole('button', { name: new RegExp(name) }).querySelector('.icon-tile');
    expect(face('房间设置')).toHaveAttribute('data-available', 'true');
    expect(face('音乐设置')).toHaveAttribute('data-available', 'false');
    const lock = render(<IonIcon name="lock-closed-outline" />).container.innerHTML;
    expect(medallion('音乐设置')?.innerHTML).toBe(lock);
    expect(medallion('房间设置')?.innerHTML).not.toBe(lock);
  });

  it('keeps a row busy and focused while its own command runs, swallowing presses', () => {
    const close = vi.fn();
    render(
      <RoomMenuSheet
        open
        onClose={close}
        menu={menu([
          menuRow('重新开始', {
            press: { kind: 'submit', submit: { key: 'restart', label: '重新开始', action: press } },
          }),
        ])}
      />,
      { wrapper: keyGroupWrapper({ inFlight: true, pendingKey: 'restart' }) },
    );
    // In flight the tile keeps its own name; its spinner is hidden, the tile states the wait.
    const row = screen.getByRole('button', { name: '重新开始' });
    expect(row.querySelector('progress.spinner')).toHaveAttribute('aria-hidden', 'true');
    expect(within(row).queryByRole('progressbar')).toBeNull();
    expect(row).toHaveAttribute('aria-busy', 'true');
    // Busy reads as unavailable: the muted tint behind the spinner.
    expect(row.querySelector('.icon-medallion')).toHaveAttribute('data-tone', 'muted');
    expect(row.querySelector('.icon-tile')).toHaveAttribute('data-available', 'false');
    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(row).not.toBeDisabled();
    fireEvent.click(row);
    expect(close).not.toHaveBeenCalled();
    expect(press).not.toHaveBeenCalled();
  });

  it('keeps a danger key in the shared Button busy look while its own command runs', () => {
    const close = vi.fn();
    render(
      <RoomMenuSheet
        open
        onClose={close}
        menu={{
          sections: [
            {
              id: 'danger',
              title: null,
              groups: [
                {
                  title: null,
                  rows: [
                    menuRow('清空座位', {
                      press: {
                        kind: 'submit',
                        submit: { key: 'clear-seats', label: '清空座位', action: press },
                      },
                    }),
                  ],
                },
              ],
            },
          ],
        }}
      />,
      { wrapper: keyGroupWrapper({ inFlight: true, pendingKey: 'clear-seats' }) },
    );
    const key = screen.getByRole('button', { name: '清空座位' });
    // The shared Button busy look: muted (aria-busy + aria-disabled), focus kept, no spinner.
    expect(key).toHaveAttribute('aria-busy', 'true');
    expect(key).toHaveAttribute('aria-disabled', 'true');
    expect(key).not.toBeDisabled();
    expect(within(key).queryByRole('progressbar')).toBeNull();
    const ownIcon = render(<IonIcon name="book-outline" />).container.innerHTML;
    expect(key.querySelector('svg')?.outerHTML).toBe(ownIcon);
    fireEvent.click(key);
    expect(close).not.toHaveBeenCalled();
    expect(press).not.toHaveBeenCalled();
  });

  it('announces the dialog a tile or a danger key opens, and none for a plain command', () => {
    render(
      <RoomMenuSheet
        open
        onClose={vi.fn()}
        menu={{
          sections: [
            {
              id: 'host',
              title: '主持',
              groups: [
                {
                  title: null,
                  rows: [menuRow('房间设置', { opensDialog: true }), menuRow('标记')],
                },
              ],
            },
            {
              id: 'danger',
              title: null,
              groups: [
                {
                  title: null,
                  rows: [
                    menuRow('清空座位', { confirmation: { title: '清空座位？' } }),
                    menuRow('离开'),
                  ],
                },
              ],
            },
          ],
        }}
      />,
      { wrapper: keyGroupWrapper() },
    );
    const popup = (name: string) =>
      screen.getByRole('button', { name: new RegExp(name) }).getAttribute('aria-haspopup');
    expect(popup('房间设置')).toBe('dialog');
    expect(popup('标记')).toBeNull();
    expect(popup('清空座位')).toBe('dialog');
    expect(popup('离开')).toBeNull();
  });

  it('keeps an unavailable danger key focusable with its reason', () => {
    const close = vi.fn();
    render(
      <RoomMenuSheet
        open
        onClose={close}
        menu={{
          sections: [
            {
              id: 'danger',
              title: null,
              groups: [
                {
                  title: null,
                  rows: [
                    menuRow('重新开始', {
                      press: { kind: 'blocked', reason: '语音播报中，请稍候' },
                    }),
                  ],
                },
              ],
            },
          ],
        }}
      />,
      { wrapper: keyGroupWrapper() },
    );
    const key = screen.getByRole('button', { name: '重新开始' });
    expect(key).toHaveAccessibleDescription('语音播报中，请稍候');
    expect(key).toHaveAttribute('aria-disabled', 'true');
    expect(key).not.toBeDisabled();
    // A locked danger key shows the lock in place of its own icon, as a locked tile does.
    const lock = render(<IonIcon name="lock-closed-outline" />).container.innerHTML;
    expect(key.querySelector('svg')?.outerHTML).toBe(lock);
    fireEvent.click(key);
    expect(close).not.toHaveBeenCalled();
    expect(press).not.toHaveBeenCalled();
  });

  it('sets the danger section apart by its id, never by its position', () => {
    const { rerender } = render(
      <RoomMenuSheet
        open
        onClose={vi.fn()}
        menu={{
          sections: [
            { id: 'manual', title: '手册', groups: [{ title: null, rows: [menuRow('玩法')] }] },
            { id: 'host', title: '主持', groups: [{ title: null, rows: [menuRow('评选 MVP')] }] },
          ],
        }}
      />,
      { wrapper: keyGroupWrapper() },
    );
    // A host section that happens to be last is a tile section like any other.
    expect(document.querySelector('.room-menu-danger')).toBeNull();
    expect(screen.getByRole('button', { name: '评选 MVP' })).not.toHaveAttribute('data-variant');
    rerender(
      <RoomMenuSheet
        open
        onClose={vi.fn()}
        menu={{
          sections: [
            { id: 'host', title: '主持', groups: [{ title: null, rows: [menuRow('音乐设置')] }] },
            { id: 'danger', title: null, groups: [{ title: null, rows: [menuRow('清空座位')] }] },
          ],
        }}
      />,
    );
    const dangerKey = screen.getByRole('button', { name: '清空座位' });
    const danger = roomMenuDangerSection(within(document.body), '清空座位');
    expect(dangerKey).toHaveAttribute('data-variant', 'danger-outline');
    expect(screen.getByRole('button', { name: '音乐设置' })).not.toHaveAttribute('data-variant');
    // Drawn after every tile section, whatever order the renderer picks its sections up in.
    const menuRoot = danger.parentElement;
    expect(menuRoot).toHaveClass('room-menu');
    expect(menuRoot?.lastElementChild).toBe(danger);
  });
});
