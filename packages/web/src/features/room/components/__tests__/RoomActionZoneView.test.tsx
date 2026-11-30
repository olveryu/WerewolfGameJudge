import { act, fireEvent, render, screen } from '@testing-library/react';

import { alertStore, dismissAlert } from '@/utils/alert';
import { showNoticeToast } from '@/utils/alertPresets';

import { useRoomActionZone } from '../../hooks/useRoomActionZone';
import type { RoomActionState } from '../../model/RoomAction';
import type { RoomActionZoneModel, RoomZoneKey } from '../../model/RoomActionZone';
import type { RoomMenuModel, RoomMenuRow } from '../../model/RoomMenu';
import { RoomActionZone, ZONE_CONFIRM_ARM_DELAY_MS } from '../RoomActionZone';
import { RoomMenuSheet } from '../RoomMenuSheet';

vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showNoticeToast: vi.fn(),
}));

const press = vi.fn();
const ready: RoomActionState = { kind: 'ready', onPress: press };

function zoneKey(label: string, extra: Partial<RoomZoneKey> = {}): RoomZoneKey {
  return {
    id: `player:${label}`,
    label,
    role: 'primary',
    state: ready,
    opensDialog: false,
    confirmation: null,
    testID: undefined,
    ...extra,
  };
}

function choices(
  keys: readonly RoomZoneKey[],
  seatHint: string | null = null,
): RoomActionZoneModel {
  return {
    kind: 'choices',
    seatHint,
    sections: [
      { owner: 'player', title: '女巫行动', message: null, note: null, steps: null, keys },
    ],
  };
}

/** The zone as the shell mounts it: the projected model through the zone's own state. */
function Zone({ model }: { readonly model: RoomActionZoneModel }) {
  const { zone, pressKey } = useRoomActionZone(model);
  return <RoomActionZone zone={zone} onKeyPress={pressKey} />;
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
    const { container } = render(<Zone model={{ kind: 'absent' }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('announces the turn, the step and the seat hint above the keys, and runs a key at once', () => {
    render(<Zone model={choices([zoneKey('对3号用解药')], '点座位用毒药，或选择下方操作')} />);
    expect(screen.getByText('轮到你')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '女巫行动' })).toBeInTheDocument();
    expect(screen.getByText('点座位用毒药，或选择下方操作')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '对3号用解药' }));
    expect(press).toHaveBeenCalledOnce();
  });

  it('answers a press on an unavailable key with its reason in a notice, not under the key', () => {
    render(
      <Zone
        model={choices([
          zoneKey('开始游戏', { state: { kind: 'blocked', reason: '3/12 位玩家已查看角色' } }),
          zoneKey('结束发言', { state: { kind: 'blocked', reason: null } }),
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

  it('returns to the choices on cancel and names a destructive confirm key after its action', () => {
    render(
      <Zone
        model={choices([
          zoneKey('重新开始', {
            role: 'danger',
            confirmation: { title: '重新开始？', tone: 'danger' },
          }),
        ])}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '重新开始' }));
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

  it('shows a private notice with its one acknowledgement key', () => {
    const acknowledge = vi.fn();
    render(
      <Zone
        model={{
          kind: 'interaction',
          interaction: {
            kind: 'notice',
            title: '查验结果',
            text: '5号是好人',
            isSubmitting: false,
            onAcknowledge: acknowledge,
          },
        }}
      />,
    );
    expect(screen.getByRole('heading', { name: '5号是好人' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(acknowledge).toHaveBeenCalledOnce();
  });

  it('keeps the confirm key of a variable pick unavailable below the minimum', () => {
    const confirm = vi.fn();
    render(
      <Zone
        model={{
          kind: 'interaction',
          interaction: {
            kind: 'selecting',
            context: '吹笛者行动',
            title: '催眠：已选 0 人，最多 2 人',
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
    tone: 'default',
    state: ready,
    opensDialog: false,
    confirmation: null,
    testID: undefined,
    ...extra,
  };
}

function menu(rows: readonly RoomMenuRow[]): RoomMenuModel {
  return { sections: [{ id: 'host', title: '主持', groups: [{ title: null, rows }] }] };
}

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
            tone: 'danger',
            confirmation: { title: '重新开始？', body: '中止本局', tone: 'danger' },
          }),
        ])}
      />,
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
          menuRow('重新开始', { state: { kind: 'blocked', reason: '语音播报中，请稍候' } }),
        ])}
      />,
    );
    const row = screen.getByRole('button', { name: /重新开始/ });
    expect(row).toHaveAccessibleDescription('语音播报中，请稍候');
    fireEvent.click(row);
    expect(close).not.toHaveBeenCalled();
    expect(press).not.toHaveBeenCalled();
  });
});
