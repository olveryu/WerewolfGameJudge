import { confirmAction } from '@/features/room/confirm';
import { alertStore, dismissAlert } from '@/utils/alert';

function clearAlert(): void {
  const alert = alertStore.getSnapshot();
  if (alert !== null) dismissAlert(alert.generation);
}

beforeEach(clearAlert);
afterEach(clearAlert);

describe('shared room confirmation entry points', () => {
  it('derives the confirmation title and gives dangerous actions their action label', () => {
    const onConfirm = vi.fn();

    confirmAction({
      label: '放逐3号',
      body: '该行动无法撤销',
      tone: 'danger',
      onConfirm,
    });

    expect(alertStore.getSnapshot()).toMatchObject({
      title: '放逐3号？',
      message: '该行动无法撤销',
      body: {
        kind: 'keys',
        keys: {
          kind: 'confirm',
          danger: true,
          dismiss: { label: '取消' },
          confirm: { label: '放逐3号' },
        },
      },
    });
  });

  it('does not append a second question mark to an already phrased title', () => {
    confirmAction({ label: '确认袭击1号？', onConfirm: vi.fn() });

    expect(alertStore.getSnapshot()?.title).toBe('确认袭击1号？');
  });

  it('hands back a way to take the unanswered question away', () => {
    const onConfirm = vi.fn();
    const withdraw = confirmAction({ label: '跳过 3 号本回合？', onConfirm });
    expect(alertStore.getSnapshot()).not.toBeNull();

    withdraw();

    expect(alertStore.getSnapshot()).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('never withdraws a newer question with an older one', () => {
    const withdrawFirst = confirmAction({ label: '第一问？', onConfirm: vi.fn() });
    confirmAction({ label: '第二问？', onConfirm: vi.fn() });

    withdrawFirst();

    expect(alertStore.getSnapshot()?.title).toBe('第二问？');
  });
});
