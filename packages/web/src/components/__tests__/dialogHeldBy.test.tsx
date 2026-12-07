/**
 * A dialog whose work runs cannot be closed (docs/DESIGN.md「按键」): while the enclosing group
 * holds `heldBy`, the close key stays visible but draws held (natively disabled, a press does
 * nothing) and Escape does nothing; once it settles both close again.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';

import { KeyGroupProvider } from '@/components/keyGroup';
import type { KeyGroupFlight } from '@/components/keyPress';
import { testKeyGroup } from '@/test-utils/keyGroup';

import { DecisionDialog } from '../DecisionDialog';
import { PanelDialog } from '../PanelDialog';

const RUNNING: KeyGroupFlight = { inFlight: true, pendingKey: 'save' };
const OTHER: KeyGroupFlight = { inFlight: true, pendingKey: 'remove' };
const IDLE: KeyGroupFlight = { inFlight: false, pendingKey: null };

function decision(flight: KeyGroupFlight, onClose: () => void, heldBy: 'any' | string[]) {
  return (
    <KeyGroupProvider group={testKeyGroup(flight, '弹窗')}>
      <DecisionDialog
        open
        onClose={onClose}
        title="编辑"
        closeButtonLabel="关闭"
        heldBy={heldBy}
        actions={{ kind: 'auto', reason: 'Closes from its close key.' }}
      >
        内容
      </DecisionDialog>
    </KeyGroupProvider>
  );
}

function panel(flight: KeyGroupFlight, onClose: () => void) {
  return (
    <KeyGroupProvider group={testKeyGroup(flight, '弹窗')}>
      <PanelDialog
        open
        title="编辑"
        closeLabel="关闭"
        onClose={onClose}
        heldBy="any"
        dismissOnEscape
        footer={null}
      >
        内容
      </PanelDialog>
    </KeyGroupProvider>
  );
}

/** zag listens on the document a tick after a dialog mounts; the key goes through userEvent. */
async function pressEscape() {
  await new Promise((resolve) => setTimeout(resolve, 50));
  await userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never }).keyboard('{Escape}');
}

describe('dialog heldBy', () => {
  it('DecisionDialog: close key held and no Escape while its work runs, both back after', async () => {
    const onClose = vi.fn();
    const { rerender } = render(decision(RUNNING, onClose, 'any'));
    const held = screen.getByRole('button', { name: '关闭' });
    expect(held).toBeDisabled();
    fireEvent.click(held);
    await pressEscape();
    expect(onClose).not.toHaveBeenCalled();

    rerender(decision(IDLE, onClose, 'any'));
    await pressEscape();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: '关闭' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('DecisionDialog: held only by the listed keys', () => {
    const onClose = vi.fn();
    const { rerender } = render(decision(OTHER, onClose, ['save']));
    expect(screen.getByRole('button', { name: '关闭' })).toBeEnabled();
    rerender(decision(RUNNING, onClose, ['save']));
    expect(screen.getByRole('button', { name: '关闭' })).toBeDisabled();
  });

  it('PanelDialog: close key held and no Escape while its work runs, both back after', async () => {
    const onClose = vi.fn();
    const { rerender } = render(panel(RUNNING, onClose));
    const held = screen.getByRole('button', { name: '关闭' });
    expect(held).toBeDisabled();
    fireEvent.click(held);
    await pressEscape();
    expect(onClose).not.toHaveBeenCalled();

    rerender(panel(IDLE, onClose));
    await pressEscape();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: '关闭' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
