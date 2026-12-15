/**
 * A dialog whose work runs cannot be closed (docs/DESIGN.md「按键」): while its group holds it, the
 * close key stays visible but draws held (natively disabled, a press does nothing), Escape and the
 * backdrop do nothing, and a sheet's drag down snaps back with its dismissal dropped; once the
 * work settles every way out closes again. `DecisionDialog` reads the hold (`heldBy`); a panel is
 * told it (`unsavedChanges.isSubmitting`, the owner's `holds`).
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import type { ComponentProps } from 'react';

import type { AppDrawer } from '@/components/AppDialog';
import { Button } from '@/components/Button';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { KeyGroupFlight, SubmitKey } from '@/components/keyPress';
import { testKeyGroup } from '@/test-utils/keyGroup';

import { DecisionDialog } from '../DecisionDialog';
import { InfoSheet } from '../InfoSheet';
import { PanelDialog, PanelSubpage } from '../PanelDialog';
import { PickerSheet } from '../PickerSheet';

type DrawerRootProps = ComponentProps<typeof AppDrawer.Root>;

const { debug, drawerRoots } = vi.hoisted(() => ({
  debug: vi.fn(),
  drawerRoots: [] as DrawerRootProps[],
}));
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  // Only debug is observed; every other level still goes to the real logger.
  return {
    ...actual,
    log: { ...actual.log, extend: (module: string) => ({ ...actual.log.extend(module), debug }) },
  };
});
// The drawer's props as the sheet hands them to zag, recorded per render; the real drawer renders.
vi.mock('@/components/AppDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/AppDialog')>();
  const RealRoot = actual.AppDrawer.Root;
  function RecordedRoot(props: DrawerRootProps) {
    drawerRoots.push(props);
    return <RealRoot {...props} />;
  }
  return { ...actual, AppDrawer: { ...actual.AppDrawer, Root: RecordedRoot } };
});

/** The drawer props of the last render. */
function lastDrawer(): DrawerRootProps {
  const props = drawerRoots.at(-1);
  if (props === undefined) throw new Error('no drawer rendered');
  return props;
}

/**
 * zag's report of a drag released past the close point: with `onOpenChange` set, a release whose
 * closest snap point is none sends CLOSE, which reports `open: false` (`setClosestSnapPoint`).
 *
 * This proves the sheet drops that report; it does not measure the snap back, which jsdom cannot
 * lay out. The snap back is zag's own (@zag-js/drawer 1.47.0, `dist/drawer.machine.mjs`): with
 * `snapToSequentialPoints`, `shouldCloseOnSwipe` is false (:407-408), so POINTER_UP takes the
 * `isDragging` branch (:243-254), whose `setClosestSnapPoint` sends CLOSE (:533-535) — a controlled
 * CLOSE only calls `onOpenChange` (:268-272) — and whose `clearDragOffset` (:251, :541-544) then
 * returns the sheet to its snap point.
 */
function releaseDragPastClose() {
  const { onOpenChange } = lastDrawer();
  if (onOpenChange === undefined) throw new Error('the sheet hands zag no onOpenChange');
  act(() => onOpenChange({ open: false }));
}

const RUNNING: KeyGroupFlight = { inFlight: true, pendingKey: 'save' };
const OTHER: KeyGroupFlight = { inFlight: true, pendingKey: 'remove' };
const IDLE: KeyGroupFlight = { inFlight: false, pendingKey: null };
const HELD_DISMISSAL = 'Kept a held sheet open on a dismissal';

beforeEach(() => {
  debug.mockClear();
  drawerRoots.length = 0;
});

function decision(flight: KeyGroupFlight, onClose: () => void, heldBy: 'any' | string[]) {
  return (
    <KeyGroupProvider group={testKeyGroup(flight, '弹窗')}>
      <DecisionDialog
        logName="HeldByTestDialog"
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

function panel(isSubmitting: boolean, onClose: () => void) {
  return (
    <PanelDialog
      open
      title="编辑"
      closeLabel="关闭"
      height="expandable"
      unsavedChanges={{ isDirty: false, isSubmitting }}
      onClose={onClose}
      footer={null}
    >
      内容
    </PanelDialog>
  );
}

/** zag listens on the document a tick after a dialog mounts; the key goes through userEvent. */
async function pressEscape() {
  await new Promise((resolve) => setTimeout(resolve, 50));
  await userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never }).keyboard('{Escape}');
}

async function pressBackdrop() {
  await new Promise((resolve) => setTimeout(resolve, 50));
  await userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never }).click(document.body);
}

describe('dialog held by its work', () => {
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

  it('PanelDialog: close key held, no Escape, no backdrop and no drag while its save runs', async () => {
    const onClose = vi.fn();
    render(panel(true, onClose));
    const held = screen.getByRole('button', { name: '关闭' });
    expect(held).toBeVisible();
    expect(held).toBeDisabled();
    fireEvent.click(held);
    await pressEscape();
    await pressBackdrop();
    // A held sheet asks zag to snap a drag back instead of closing on a swipe, and to ignore
    // Escape and outside presses.
    expect(lastDrawer()).toMatchObject({
      snapToSequentialPoints: true,
      closeOnEscape: false,
      closeOnInteractOutside: false,
    });
    releaseDragPastClose();
    expect(onClose).not.toHaveBeenCalled();
    expect(debug).toHaveBeenCalledWith(HELD_DISMISSAL, { sheet: '编辑' });
    expect(screen.getByRole('button', { name: '关闭' })).toBeInTheDocument();
  });

  it('PanelDialog: every way out closes again once the save settles', async () => {
    const onClose = vi.fn();
    const { rerender } = render(panel(true, onClose));
    rerender(panel(false, onClose));
    expect(lastDrawer()).toMatchObject({
      snapToSequentialPoints: false,
      closeOnEscape: true,
      closeOnInteractOutside: true,
    });
    const close = screen.getByRole('button', { name: '关闭' });
    expect(close).toBeEnabled();
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
    releaseDragPastClose();
    expect(onClose).toHaveBeenCalledTimes(2);
    await pressEscape();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(3));
    expect(debug).not.toHaveBeenCalledWith(HELD_DISMISSAL, expect.anything());
  });

  it('InfoSheet: a held look snaps a drag back and drops its dismissal, with no unsaved form', () => {
    const onClose = vi.fn();
    render(
      <InfoSheet open title="玩家资料" onClose={onClose} cornerCloseLabel="关闭玩家资料" held>
        资料
      </InfoSheet>,
    );
    expect(screen.getByRole('button', { name: '关闭玩家资料' })).toBeDisabled();
    expect(lastDrawer()).toMatchObject({
      snapToSequentialPoints: true,
      closeOnEscape: false,
      closeOnInteractOutside: false,
    });
    releaseDragPastClose();
    expect(onClose).not.toHaveBeenCalled();
    expect(debug).toHaveBeenCalledWith(HELD_DISMISSAL, { sheet: '玩家资料' });
  });

  it("PanelSubpage: its save holds its back key and the panel's close key", async () => {
    const onClose = vi.fn();
    const onBack = vi.fn();
    function rulesStep(isSubmitting: boolean) {
      return (
        <PanelDialog
          open
          title="房间设置"
          closeLabel="关闭"
          height="full"
          unsavedChanges={null}
          onClose={onClose}
          footer={null}
        >
          <PanelSubpage
            title="游戏规则"
            unsavedChanges={{ isDirty: false, isSubmitting }}
            onBack={onBack}
            footer={null}
          >
            规则
          </PanelSubpage>
        </PanelDialog>
      );
    }
    const { rerender } = render(rulesStep(true));
    const back = await screen.findByRole('button', { name: '返回' });
    await waitFor(() => expect(back).toBeDisabled());
    fireEvent.click(back);
    releaseDragPastClose();
    expect(onBack).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    rerender(rulesStep(false));
    await waitFor(() => expect(screen.getByRole('button', { name: '返回' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("a panel told by its owner's group: held from the press until the save settles", async () => {
    let settle: () => void = () => undefined;
    const onClose = vi.fn();
    function Settings() {
      const keys = useKeyGroup('房间设置');
      const save: SubmitKey = {
        key: 'save',
        label: '保存设置',
        action: () =>
          new Promise<void>((resolve) => {
            settle = resolve;
          }),
      };
      return (
        <KeyGroupProvider group={keys}>
          <PanelDialog
            open
            title="房间设置"
            closeLabel="关闭"
            height="full"
            unsavedChanges={{ isDirty: false, isSubmitting: keys.holds('any') }}
            onClose={onClose}
            footer={<Button submit={save}>保存</Button>}
          >
            表单
          </PanelDialog>
        </KeyGroupProvider>
      );
    }
    render(<Settings />);
    expect(screen.getByRole('button', { name: '关闭' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '关闭' })).toBeDisabled());
    releaseDragPastClose();
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => settle());
    await waitFor(() => expect(screen.getByRole('button', { name: '关闭' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('sheet focus', () => {
  it("leaves zag's own focus placement when a sheet names no focus elements", () => {
    render(
      <PickerSheet open title="筛选" onClose={vi.fn()}>
        选项
      </PickerSheet>,
    );
    expect(lastDrawer().initialFocusEl).toBeUndefined();
    expect(lastDrawer().finalFocusEl).toBeUndefined();
  });
});
