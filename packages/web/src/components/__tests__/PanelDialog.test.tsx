/**
 * PanelDialog: a dialog opened from a confirmation alert's action outlives that alert; its
 * placement per width and presentation; a form asks before discarding edits; a pushed subpage; a
 * panel's own tab bar sits in the fixed tab row outside the scrolling body.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { useState } from 'react';

import { AlertHost } from '@/components/AlertHost';
import { sectionByHeading } from '@/test-utils/sectionByHeading';
import { pickSelectOption, selectTrigger } from '@/test-utils/select';
import { showConfirmAlert } from '@/utils/alertPresets';

import { InfoSheet } from '../InfoSheet';
import {
  PanelDialog,
  PanelDialogSelectBar,
  PanelDialogTabBar,
  PanelOrSubpage,
  PanelSubpage,
  type UnsavedChanges,
  useDeclareUnsavedChanges,
} from '../PanelDialog';
import { SHEET_DOCK_MAX_VIEWPORT, SIDE_PANEL_MIN_VIEWPORT } from '../sheetSize';
import { TabList, TabPanel, Tabs } from '../Tabs';

const { debug } = vi.hoisted(() => ({ debug: vi.fn() }));
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  // Only debug is observed; every other level still goes to the real logger.
  return {
    ...actual,
    log: { ...actual.log, extend: (module: string) => ({ ...actual.log.extend(module), debug }) },
  };
});

function ConfirmedDialog() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => showConfirmAlert('查看本局复盘？', '复盘含全员身份', () => setIsOpen(true))}
      >
        本局复盘
      </button>
      {isOpen && (
        <PanelDialog
          open
          height="expandable"
          unsavedChanges={null}
          title="本局复盘"
          testId="panel-dialog"
          onClose={() => setIsOpen(false)}
          footer={null}
        >
          详情
        </PanelDialog>
      )}
    </>
  );
}

/** jsdom has no layout: the viewport width the dialog reads is pinned per test. */
function setViewportWidth(width: number) {
  Object.defineProperty(document.documentElement, 'clientWidth', {
    configurable: true,
    value: width,
  });
}

describe('PanelDialog placement', () => {
  afterEach(() => {
    Reflect.deleteProperty(document.documentElement, 'clientWidth');
  });

  function renderAt(width: number, presentation?: 'sheet' | 'centered' | 'side') {
    setViewportWidth(width);
    render(
      <PanelDialog
        open
        title="词条详情"
        height="expandable"
        unsavedChanges={null}
        presentation={presentation}
        onClose={vi.fn()}
        footer={null}
      >
        内容
      </PanelDialog>,
    );
    return screen.getByRole('dialog', { name: '词条详情' });
  }

  it('docks to the bottom edge below SHEET_DOCK_MAX_VIEWPORT, with a grabber', () => {
    const dialog = renderAt(SHEET_DOCK_MAX_VIEWPORT - 1);
    expect(dialog).toHaveAttribute('data-placement', 'bottom');
    expect(dialog).toHaveAttribute('data-height', 'expandable');
    expect(dialog.querySelector('.bottom-sheet-grabber')).not.toBeNull();
  });

  it('is a card from SHEET_DOCK_MAX_VIEWPORT, without a grabber', () => {
    const dialog = renderAt(SHEET_DOCK_MAX_VIEWPORT);
    expect(dialog).toHaveAttribute('data-placement', 'center');
    expect(dialog.querySelector('.bottom-sheet-grabber')).toBeNull();
  });

  it('stays a card on a phone when centered', () => {
    expect(renderAt(SHEET_DOCK_MAX_VIEWPORT - 1, 'centered')).toHaveAttribute(
      'data-placement',
      'center',
    );
  });

  it('docks against the inline-end edge from SIDE_PANEL_MIN_VIEWPORT when side', () => {
    expect(renderAt(SIDE_PANEL_MIN_VIEWPORT, 'side')).toHaveAttribute('data-placement', 'end');
  });

  it('is the card below SIDE_PANEL_MIN_VIEWPORT when side', () => {
    expect(renderAt(SIDE_PANEL_MIN_VIEWPORT - 1, 'side')).toHaveAttribute(
      'data-placement',
      'center',
    );
  });
});

/**
 * A press on the scrim of the top surface. zag listens for outside presses a tick after mount and
 * ignores presses in the content box (jsdom boxes are all at the origin). The scrim is pressed, not
 * `document.body`: user-event caches its pointer-events verdict on the element, and the body is
 * shared by every test (a modal sets it to `none`).
 */
async function pressOutside() {
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  const backdrops = document.querySelectorAll(
    '[data-scope="drawer"][data-part="backdrop"], [data-scope="dialog"][data-part="backdrop"]',
  );
  const backdrop = backdrops.item(backdrops.length - 1);
  if (backdrop === null) throw new Error('pressOutside: no backdrop is rendered');
  const user = userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
  await user.pointer({
    keys: '[MouseLeft]',
    target: backdrop,
    coords: { clientX: 200, clientY: 200 },
  });
}

describe('PanelDialog', () => {
  it('does not render an empty footer when none is provided', () => {
    render(
      <PanelDialog
        height="fit"
        unsavedChanges={null}
        open
        title="详情"
        onClose={vi.fn()}
        footer={null}
      >
        内容
      </PanelDialog>,
    );
    expect(screen.getByRole('dialog').querySelector('footer')).toBeNull();
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <PanelDialog
        height="fit"
        unsavedChanges={null}
        open
        title="设置"
        onClose={onClose}
        footer={null}
      >
        内容
      </PanelDialog>,
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  describe('exit', () => {
    // jsdom loads no stylesheet: give the closed surface a running exit, as `AppDialog.css` does.
    beforeEach(() => {
      const computed = window.getComputedStyle.bind(window);
      vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
        const styles = computed(element, pseudo);
        if (!(element instanceof HTMLElement) || element.dataset.part !== 'content') return styles;
        const isExiting = () => element.dataset.state === 'closed';
        Object.defineProperty(styles, 'animationName', {
          get: () => (isExiting() ? 'app-dialog-pop-out' : 'none'),
        });
        Object.defineProperty(styles, 'animationDuration', {
          get: () => (isExiting() ? '100ms' : '0s'),
        });
        return styles;
      });
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    /** A caller that owns `open`, as every overlay caller does. */
    function ControlledPanel({
      onClose,
      onExitComplete,
    }: {
      readonly onClose: () => void;
      readonly onExitComplete: () => void;
    }) {
      const [isOpen, setIsOpen] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setIsOpen(true)}>
            重开
          </button>
          <PanelDialog
            height="fit"
            unsavedChanges={null}
            open={isOpen}
            title="设置"
            onClose={() => {
              onClose();
              setIsOpen(false);
            }}
            onExitComplete={onExitComplete}
            testId="panel-dialog"
            footer={null}
          >
            内容
          </PanelDialog>
        </>
      );
    }

    it('asks the caller to close at once, then plays the exit before it unmounts', async () => {
      const onClose = vi.fn();
      const onExitComplete = vi.fn();
      render(<ControlledPanel onClose={onClose} onExitComplete={onExitComplete} />);

      fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
      expect(onClose).toHaveBeenCalledOnce();
      const content = screen.getByTestId('panel-dialog');
      await waitFor(() => expect(content).toHaveAttribute('data-state', 'closed'));
      // The presence reads the exit a frame after `open` clears, then waits for its end.
      await act(() => new Promise((resolve) => requestAnimationFrame(resolve)));
      expect(onExitComplete).not.toHaveBeenCalled();

      fireEvent.animationEnd(content, { animationName: 'app-dialog-pop-out' });
      await waitFor(() => expect(screen.queryByTestId('panel-dialog')).toBeNull());
      expect(onExitComplete).toHaveBeenCalledOnce();
      // The drawer reports the close again when its exit ends; the caller hears it once.
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('reopens on the same surface when opened again during its exit', async () => {
      const onExitComplete = vi.fn();
      render(<ControlledPanel onClose={vi.fn()} onExitComplete={onExitComplete} />);

      fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
      const content = screen.getByTestId('panel-dialog');
      await waitFor(() => expect(content).toHaveAttribute('data-state', 'closed'));
      fireEvent.click(screen.getByRole('button', { name: '重开', hidden: true }));

      await waitFor(() => expect(content).toHaveAttribute('data-state', 'open'));
      expect(onExitComplete).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: '设置' })).toBeVisible();
    });

    it('is not closed by the exit it left when reopened during it', async () => {
      // zag reports `open: false` again when an exit ends (machine.mjs `closing` → `closed`):
      // that late report must not close the panel the caller has opened again.
      const onClose = vi.fn();
      const onExitComplete = vi.fn();
      render(<ControlledPanel onClose={onClose} onExitComplete={onExitComplete} />);

      fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
      const content = screen.getByTestId('panel-dialog');
      await waitFor(() => expect(content).toHaveAttribute('data-state', 'closed'));
      fireEvent.click(screen.getByRole('button', { name: '重开', hidden: true }));
      await waitFor(() => expect(content).toHaveAttribute('data-state', 'open'));

      fireEvent.animationEnd(content, { animationName: 'app-dialog-pop-out' });
      await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
      expect(onClose).toHaveBeenCalledOnce();
      expect(onExitComplete).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: '设置' })).toHaveAttribute('data-state', 'open');
    });
  });

  it('closes on a press outside it', async () => {
    const onClose = vi.fn();
    render(
      <PanelDialog
        height="fit"
        unsavedChanges={null}
        open
        title="设置"
        onClose={onClose}
        footer={null}
      >
        内容
      </PanelDialog>,
    );
    await pressOutside();
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it('does not close on a press outside it when centered', async () => {
    const onClose = vi.fn();
    render(
      <PanelDialog
        height="fit"
        unsavedChanges={null}
        presentation="centered"
        open
        title="设置"
        onClose={onClose}
        footer={null}
      >
        内容
      </PanelDialog>,
    );
    await pressOutside();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stays open after the confirmation alert that opened it closes', async () => {
    render(
      <>
        <ConfirmedDialog />
        <AlertHost />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: '本局复盘' }));
    await screen.findByText('查看本局复盘？');
    fireEvent.click(screen.getByRole('button', { name: '确定' }));

    await waitFor(() => expect(screen.queryByText('查看本局复盘？')).toBeNull());
    expect(screen.getByTestId('panel-dialog')).toBeInTheDocument();
  });
});

function TabbedPanel() {
  const [tab, setTab] = useState('log');
  return (
    <PanelDialog
      height="fit"
      unsavedChanges={null}
      open
      title="公告与反馈"
      onClose={vi.fn()}
      footer={null}
    >
      <Tabs value={tab} onValueChange={setTab}>
        <PanelDialogTabBar
          label="公告与反馈"
          variant="underline"
          items={[
            { value: 'log', label: '更新日志' },
            { value: 'feedback', label: '意见反馈' },
          ]}
        />
        <TabPanel value="log">日志正文</TabPanel>
        <TabPanel value="feedback">反馈正文</TabPanel>
      </Tabs>
    </PanelDialog>
  );
}

describe('PanelDialogTabBar', () => {
  it('places the tab bar in the tab row under the heading, outside the scrolling body', () => {
    render(<TabbedPanel />);
    const tabList = screen.getByRole('tablist', { name: '公告与反馈' });
    const row = tabList.closest('.panel-dialog-tabs');
    expect(row).not.toBeNull();
    expect(tabList.closest('.bottom-sheet-body')).toBeNull();
    // Heading, then the tab row, then the body: the bar never scrolls with the content.
    const rowHost = row?.parentElement;
    expect(rowHost?.previousElementSibling).toHaveClass('bottom-sheet-header');
    expect(rowHost?.nextElementSibling).toHaveClass('bottom-sheet-body');
    expect(screen.getByText('日志正文').closest('.bottom-sheet-body')).not.toBeNull();
  });

  it('keeps the tabs root driving the panels in the body', async () => {
    render(<TabbedPanel />);
    await userEvent.click(screen.getByRole('tab', { name: '意见反馈' }));
    expect(screen.getByRole('tab', { name: '意见反馈' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('反馈正文')).toBeVisible();
    expect(screen.getByText('日志正文')).not.toBeVisible();
  });

  it('leaves the tab row empty when the panel has no tab bar', () => {
    render(
      <PanelDialog
        height="fit"
        unsavedChanges={null}
        open
        title="设置"
        testId="panel-dialog"
        onClose={vi.fn()}
        footer={null}
      >
        内容
      </PanelDialog>,
    );
    expect(
      screen.getByTestId('panel-dialog').querySelector('.panel-dialog-tabs'),
    ).toBeEmptyDOMElement();
  });

  it('fails fast outside a PanelDialog', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <Tabs value="log" onValueChange={vi.fn()}>
          <PanelDialogTabBar
            label="分类"
            variant="underline"
            items={[{ value: 'log', label: '日志' }]}
          />
        </Tabs>,
      ),
    ).toThrow('PanelDialogTabBar renders only inside a PanelDialog');
  });

  it('fails fast in a dialog opened from a panel body: the outer panel row is not its own', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <PanelDialog
          height="fit"
          unsavedChanges={null}
          open
          title="对局记录"
          onClose={vi.fn()}
          footer={null}
        >
          <InfoSheet open title="详情" onClose={vi.fn()}>
            <Tabs value="log" onValueChange={vi.fn()}>
              <PanelDialogTabBar
                label="分类"
                variant="underline"
                items={[{ value: 'log', label: '日志' }]}
              />
            </Tabs>
          </InfoSheet>
        </PanelDialog>,
      ),
    ).toThrow('PanelDialogTabBar renders only inside a PanelDialog');
  });
});

describe('PanelDialogSelectBar', () => {
  it('places the labelled drop-down in the tab row under the heading, outside the body', async () => {
    const onChange = vi.fn();
    render(
      <PanelDialog
        height="fit"
        unsavedChanges={null}
        open
        title="配置身份牌"
        onClose={vi.fn()}
        footer={null}
      >
        <PanelDialogSelectBar
          label="身份"
          name="identity"
          options={[
            { value: '1', label: '预言家' },
            { value: '2', label: '女巫' },
          ]}
          value="1"
          onChange={onChange}
        />
        身份表单
      </PanelDialog>,
    );
    const trigger = selectTrigger(screen, '身份');
    expect(trigger.closest('.panel-dialog-tabs')).not.toBeNull();
    expect(trigger.closest('.bottom-sheet-body')).toBeNull();
    expect(screen.getByText('身份表单').closest('.bottom-sheet-body')).not.toBeNull();
    await pickSelectOption(screen, '身份', '女巫');
    expect(onChange).toHaveBeenCalledWith('2');
  });

  it('fails fast outside a PanelDialog', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <PanelDialogSelectBar
          label="身份"
          name="identity"
          options={[{ value: '1', label: '预言家' }]}
          value="1"
          onChange={vi.fn()}
        />,
      ),
    ).toThrow('PanelDialogSelectBar renders only inside a PanelDialog');
  });
});

describe('TabList in a panel body', () => {
  it('fails fast unless it declares one section of the content', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <PanelDialog
          height="fit"
          unsavedChanges={null}
          open
          title="设置"
          onClose={vi.fn()}
          footer={null}
        >
          <Tabs value="a" onValueChange={vi.fn()}>
            <TabList label="分类" variant="underline" items={[{ value: 'a', label: '甲' }]} />
          </Tabs>
        </PanelDialog>,
      ),
    ).toThrow('TabList "分类" is in a PanelDialog body');
  });

  it('stays in place in the body with scope="section"', () => {
    render(
      <PanelDialog
        height="fit"
        unsavedChanges={null}
        open
        title="设置"
        onClose={vi.fn()}
        footer={null}
      >
        <Tabs value="a" onValueChange={vi.fn()}>
          <TabList
            scope="section"
            label="阵营"
            variant="underline"
            items={[{ value: 'a', label: '甲' }]}
          />
        </Tabs>
      </PanelDialog>,
    );
    expect(
      screen.getByRole('tablist', { name: '阵营' }).closest('.bottom-sheet-body'),
    ).not.toBeNull();
  });

  it('is free again in a dialog opened from the panel body', () => {
    render(
      <PanelDialog
        height="fit"
        unsavedChanges={null}
        open
        title="设置"
        onClose={vi.fn()}
        footer={null}
      >
        <InfoSheet open title="详情" onClose={vi.fn()}>
          <Tabs value="a" onValueChange={vi.fn()}>
            <TabList label="分类" variant="underline" items={[{ value: 'a', label: '甲' }]} />
          </Tabs>
        </InfoSheet>
      </PanelDialog>,
    );
    expect(screen.getByRole('tablist', { name: '分类' })).toBeInTheDocument();
  });
});

describe('PanelDialog form', () => {
  function Form({
    isDirty,
    isSubmitting,
    onClose,
  }: {
    readonly isDirty: boolean;
    readonly isSubmitting: boolean;
    readonly onClose: () => void;
  }) {
    return (
      <>
        <PanelDialog
          open
          title="房间设置"
          height="full"
          unsavedChanges={{ isDirty, isSubmitting }}
          onClose={onClose}
          footer={<button type="button">保存</button>}
        >
          表单
        </PanelDialog>
        <AlertHost />
      </>
    );
  }

  it('opens at full height with the footer pinned under the body', () => {
    render(<Form isDirty={false} isSubmitting={false} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: '房间设置' });
    expect(dialog).toHaveAttribute('data-height', 'full');
    expect(dialog.querySelector('.bottom-sheet-body')?.nextElementSibling).toHaveClass(
      'panel-dialog-footer',
    );
  });

  it('closes at once without edits', () => {
    debug.mockClear();
    const onClose = vi.fn();
    render(<Form isDirty={false} isSubmitting={false} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    expect(onClose).toHaveBeenCalledOnce();
    // Nothing held the close: nothing to log.
    expect(debug).not.toHaveBeenCalledWith(
      'Close requested with unsaved changes',
      expect.anything(),
    );
  });

  it('asks before discarding edits, and closes on confirm', async () => {
    const onClose = vi.fn();
    render(<Form isDirty isSubmitting={false} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    await screen.findByText('放弃修改？');
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确定' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it('asks on Escape too', async () => {
    const onClose = vi.fn();
    render(<Form isDirty isSubmitting={false} onClose={onClose} />);
    await userEvent.keyboard('{Escape}');
    await screen.findByText('放弃修改？');
    expect(onClose).not.toHaveBeenCalled();
    // Keep editing: the form stays open and the queue is empty for the next case.
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByText('放弃修改？')).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('logs the panel form as what holds the close, and the close key as how it was asked', async () => {
    debug.mockClear();
    render(<Form isDirty isSubmitting={false} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    await screen.findByText('放弃修改？');
    // Dismiss the card first: a failed assertion must not leave it queued for the next case.
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByText('放弃修改？')).toBeNull());
    expect(debug).toHaveBeenCalledWith('Close requested with unsaved changes', {
      panel: '房间设置',
      heldBy: ['面板表单'],
      via: 'close-key',
    });
  });

  it('stays open while a save is in flight', () => {
    const onClose = vi.fn();
    render(<Form isDirty isSubmitting onClose={onClose} />);
    // The close key stays visible but held (docs/DESIGN.md「按键」).
    expect(screen.getByRole('button', { name: '关闭详情' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('放弃修改？')).toBeNull();
  });
});

describe('PanelSubpage', () => {
  function Settings({ onClose }: { readonly onClose: () => void }) {
    const [isPickerOpen, setIsPickerOpen] = useState(false);
    const [board, setBoard] = useState('预女猎白');
    return (
      <PanelDialog
        open
        title="房间设置"
        height="full"
        unsavedChanges={null}
        onClose={onClose}
        footer={<button type="button">保存</button>}
      >
        <button type="button" onClick={() => setIsPickerOpen(true)}>
          {board}
        </button>
        {isPickerOpen && (
          <PanelSubpage
            title="选择板子"
            unsavedChanges={null}
            onBack={() => setIsPickerOpen(false)}
            footer={null}
          >
            <button
              type="button"
              onClick={() => {
                setBoard('狼王守卫');
                setIsPickerOpen(false);
              }}
            >
              狼王守卫
            </button>
          </PanelSubpage>
        )}
      </PanelDialog>
    );
  }

  it('takes the sheet over with its own back key and title, keeping the content mounted', async () => {
    render(<Settings onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '预女猎白' }));
    const back = await screen.findByRole('button', { name: '返回' });
    expect(back).toHaveFocus();
    expect(screen.getByRole('heading', { name: '选择板子' })).toBeInTheDocument();
    const dialog = screen.getByRole('dialog', { name: '房间设置' });
    expect(dialog.querySelector('.bottom-sheet-subpage')).not.toBeEmptyDOMElement();
    // The panel's own page stays mounted underneath (the draft is kept).
    expect(dialog.querySelector('.bottom-sheet-page')).toContainElement(
      screen.getByRole('button', { name: '预女猎白', hidden: true }),
    );
  });

  it('goes back on its back key and returns focus to the control that opened it', async () => {
    render(<Settings onClose={vi.fn()} />);
    const opener = screen.getByRole('button', { name: '预女猎白' });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(await screen.findByRole('button', { name: '返回' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: '选择板子' })).toBeNull());
    expect(opener).toHaveFocus();
  });

  it('goes back on Escape without closing the panel', async () => {
    const onClose = vi.fn();
    render(<Settings onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: '预女猎白' }));
    await screen.findByRole('button', { name: '返回' });
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('heading', { name: '选择板子' })).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('returns to the panel with the pick applied', async () => {
    render(<Settings onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '预女猎白' }));
    fireEvent.click(await screen.findByRole('button', { name: '狼王守卫' }));
    expect(await screen.findByRole('button', { name: '狼王守卫' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '选择板子' })).toBeNull();
  });

  it('fails fast outside a PanelDialog', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <PanelSubpage title="选择板子" unsavedChanges={null} onBack={vi.fn()} footer={null}>
          内容
        </PanelSubpage>,
      ),
    ).toThrow('PanelSubpage renders only inside a PanelDialog');
  });
});

/** A draft deep in a panel's body, declared to the panel. */
function DeclaredDraft({ unsavedChanges }: { readonly unsavedChanges: UnsavedChanges }) {
  useDeclareUnsavedChanges('意见反馈', unsavedChanges);
  return <p>反馈草稿</p>;
}

describe('unsaved changes declared in a panel', () => {
  function Announcements({
    unsavedChanges,
    onClose,
  }: {
    readonly unsavedChanges: UnsavedChanges;
    readonly onClose: () => void;
  }) {
    return (
      <>
        <PanelDialog
          open
          title="公告与反馈"
          height="expandable"
          unsavedChanges={null}
          onClose={onClose}
          footer={null}
        >
          <DeclaredDraft unsavedChanges={unsavedChanges} />
        </PanelDialog>
        <AlertHost />
      </>
    );
  }

  it('asks before a partly open panel with a dirty draft closes, from the backdrop too', async () => {
    const onClose = vi.fn();
    render(
      <Announcements unsavedChanges={{ isDirty: true, isSubmitting: false }} onClose={onClose} />,
    );
    expect(screen.getByRole('dialog', { name: '公告与反馈' })).toHaveAttribute(
      'data-height',
      'expandable',
    );
    await pressOutside();
    await screen.findByText('放弃修改？');
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确定' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it('logs the declared draft as what holds the close, and a dismissal as how it was asked', async () => {
    debug.mockClear();
    render(
      <Announcements unsavedChanges={{ isDirty: true, isSubmitting: false }} onClose={vi.fn()} />,
    );
    await pressOutside();
    await screen.findByText('放弃修改？');
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByText('放弃修改？')).toBeNull());
    expect(debug).toHaveBeenCalledWith('Close requested with unsaved changes', {
      panel: '公告与反馈',
      heldBy: ['意见反馈'],
      via: 'dismiss',
    });
  });

  it('logs the panel form before the drafts declared in it when both hold the close', async () => {
    debug.mockClear();
    render(
      <>
        <PanelDialog
          open
          title="房间设置"
          height="full"
          unsavedChanges={{ isDirty: true, isSubmitting: false }}
          onClose={vi.fn()}
          footer={null}
        >
          <DeclaredDraft unsavedChanges={{ isDirty: true, isSubmitting: false }} />
        </PanelDialog>
        <AlertHost />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    await screen.findByText('放弃修改？');
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByText('放弃修改？')).toBeNull());
    expect(debug).toHaveBeenCalledWith('Close requested with unsaved changes', {
      panel: '房间设置',
      heldBy: ['面板表单', '意见反馈'],
      via: 'close-key',
    });
  });

  it('holds the panel while the draft is being sent', async () => {
    const onClose = vi.fn();
    render(
      <Announcements unsavedChanges={{ isDirty: true, isSubmitting: true }} onClose={onClose} />,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: '关闭详情' })).toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('放弃修改？')).toBeNull();
  });

  it('closes at once once the draft is clean or gone', () => {
    const onClose = vi.fn();
    render(
      <Announcements unsavedChanges={{ isDirty: false, isSubmitting: false }} onClose={onClose} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('declares nothing on a page, where there is no panel close to guard', () => {
    render(<DeclaredDraft unsavedChanges={{ isDirty: true, isSubmitting: false }} />);
    expect(screen.getByText('反馈草稿')).toBeInTheDocument();
  });
});

describe('PanelSubpage unsaved changes', () => {
  function RulesStep({
    unsavedChanges,
    onClose,
    onBack,
  }: {
    readonly unsavedChanges: UnsavedChanges;
    readonly onClose: () => void;
    readonly onBack: () => void;
  }) {
    return (
      <>
        <PanelDialog
          open
          title="房间设置"
          height="full"
          unsavedChanges={null}
          onClose={onClose}
          footer={null}
        >
          <PanelSubpage
            title="游戏规则"
            unsavedChanges={unsavedChanges}
            onBack={onBack}
            footer={<button type="button">保存配置</button>}
          >
            规则
          </PanelSubpage>
        </PanelDialog>
        <AlertHost />
      </>
    );
  }

  it('holds the step and the whole panel while its save is in flight', async () => {
    const onClose = vi.fn();
    const onBack = vi.fn();
    render(
      <RulesStep
        unsavedChanges={{ isDirty: false, isSubmitting: true }}
        onClose={onClose}
        onBack={onBack}
      />,
    );
    const back = await screen.findByRole('button', { name: '返回' });
    await waitFor(() => expect(back).toBeDisabled());
    expect(screen.getByRole('button', { name: '关闭详情' })).toBeDisabled();
    fireEvent.click(back);
    await userEvent.keyboard('{Escape}');
    await pressOutside();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(onBack).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('放弃修改？')).toBeNull();
  });

  it('asks before leaving a dirty step, by its back key and by the panel backdrop', async () => {
    const onClose = vi.fn();
    const onBack = vi.fn();
    render(
      <RulesStep
        unsavedChanges={{ isDirty: true, isSubmitting: false }}
        onClose={onClose}
        onBack={onBack}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: '返回' }));
    await screen.findByText('放弃修改？');
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByText('放弃修改？')).toBeNull());
    expect(onBack).not.toHaveBeenCalled();

    await pressOutside();
    await screen.findByText('放弃修改？');
    fireEvent.click(screen.getByRole('button', { name: '确定' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onBack).not.toHaveBeenCalled();
  });
});

describe('PanelSubpage stack', () => {
  function Picker({
    onClose,
    isPickerInitiallyOpen = true,
  }: {
    readonly onClose: () => void;
    readonly isPickerInitiallyOpen?: boolean;
  }) {
    const [isPickerOpen, setIsPickerOpen] = useState(isPickerInitiallyOpen);
    const [strategy, setStrategy] = useState<string | null>(null);
    return (
      <PanelDialog
        open
        title="房间设置"
        height="full"
        unsavedChanges={null}
        onClose={onClose}
        footer={null}
      >
        <p>角色配置</p>
        <button
          type="button"
          onClick={() => {
            setIsPickerOpen(true);
            setStrategy('狼王守卫');
          }}
        >
          直接看狼王守卫攻略
        </button>
        {isPickerOpen && (
          <PanelSubpage
            title="选择板子"
            unsavedChanges={null}
            onBack={() => setIsPickerOpen(false)}
            footer={null}
          >
            <button type="button" onClick={() => setStrategy('狼王守卫')}>
              狼王守卫攻略
            </button>
            {strategy !== null && (
              <PanelSubpage
                title={`${strategy} · 攻略`}
                unsavedChanges={null}
                onBack={() => setStrategy(null)}
                footer={null}
              >
                <Tabs value="a" onValueChange={vi.fn()}>
                  <PanelDialogTabBar
                    label="攻略"
                    variant="underline"
                    items={[{ value: 'a', label: '好人' }]}
                  />
                  <TabPanel value="a">好人打法</TabPanel>
                </Tabs>
              </PanelSubpage>
            )}
          </PanelSubpage>
        )}
      </PanelDialog>
    );
  }

  it('shows only the top subpage, with its tabs in its own tab row', async () => {
    render(<Picker onClose={vi.fn()} />);
    const opener = await screen.findByRole('button', { name: '狼王守卫攻略' });
    opener.focus();
    fireEvent.click(opener);
    const strategy = (await screen.findByRole('heading', { name: '狼王守卫 · 攻略' })).closest(
      'section',
    );
    expect(strategy).toBeVisible();
    expect(
      screen.getByRole('heading', { name: '选择板子', hidden: true }).closest('section'),
    ).toHaveAttribute('hidden');
    const tabRow = strategy?.querySelector(':scope > .panel-dialog-tabs');
    expect(tabRow).toContainElement(screen.getByRole('tablist', { name: '攻略' }));
    expect(strategy?.querySelector('.panel-subpage-body')).not.toContainElement(
      screen.getByRole('tablist', { name: '攻略' }),
    );
  });

  it('keeps the current step when Escape has already been consumed', async () => {
    render(<Picker onClose={vi.fn()} />);
    const opener = await screen.findByRole('button', { name: '狼王守卫攻略' });
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    escape.preventDefault();
    fireEvent(opener, escape);
    expect(opener).toBeVisible();
  });

  it('goes back one step on Escape, uncovering the page below with focus on its opener', async () => {
    const onClose = vi.fn();
    render(<Picker onClose={onClose} />);
    const opener = await screen.findByRole('button', { name: '狼王守卫攻略' });
    opener.focus();
    fireEvent.click(opener);
    await screen.findByRole('heading', { name: '狼王守卫 · 攻略' });
    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: '狼王守卫 · 攻略' })).toBeNull(),
    );
    const picker = screen.getByRole('heading', { name: '选择板子' }).closest('section');
    expect(picker).not.toHaveAttribute('hidden');
    expect(picker).toHaveAttribute('data-uncovered', 'true');
    expect(opener).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stacks a page and the subpage in its body mounted in one commit by structure', async () => {
    // One press mounts the picker and the strategy in its body together: React runs the
    // strategy's layout effects before the picker's, and the stack still follows the tree.
    render(<Picker onClose={vi.fn()} isPickerInitiallyOpen={false} />);
    const opener = await screen.findByRole('button', { name: '直接看狼王守卫攻略' });
    opener.focus();
    fireEvent.click(opener);
    const strategy = (await screen.findByRole('heading', { name: '狼王守卫 · 攻略' })).closest(
      'section',
    );
    expect(strategy).toBeVisible();
    const picker = screen
      .getByRole('heading', { name: '选择板子', hidden: true })
      .closest('section');
    expect(picker).toHaveAttribute('hidden');
    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: '狼王守卫 · 攻略' })).toBeNull(),
    );
    expect(picker).not.toHaveAttribute('hidden');
    // No control on the picker opened the strategy: focus lands on the uncovered page's back key.
    expect(screen.getByRole('button', { name: '返回' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('heading', { name: '选择板子' })).toBeNull());
    expect(opener).toHaveFocus();
  });

  it('fails fast when two subpages are pushed from one page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <PanelDialog
          open
          title="房间设置"
          height="full"
          unsavedChanges={null}
          onClose={vi.fn()}
          footer={null}
        >
          <PanelSubpage title="选择板子" unsavedChanges={null} onBack={vi.fn()} footer={null}>
            板子
          </PanelSubpage>
          <PanelSubpage title="游戏规则" unsavedChanges={null} onBack={vi.fn()} footer={null}>
            规则
          </PanelSubpage>
        </PanelDialog>,
      ),
    ).toThrow(
      'Panel「房间设置」pushes subpage 「游戏规则」 from the panel content while 「选择板子」 is already open from it',
    );
  });
});

describe('a panel never opens over a panel', () => {
  it('fails fast for a PanelDialog in a panel body, naming both panels', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <PanelDialog
          open
          title="房间设置"
          height="full"
          unsavedChanges={null}
          onClose={vi.fn()}
          footer={null}
        >
          <PanelDialog
            open
            title="配置身份牌"
            height="full"
            unsavedChanges={null}
            onClose={vi.fn()}
            footer={null}
          >
            身份
          </PanelDialog>
        </PanelDialog>,
      ),
    ).toThrow('PanelDialog「配置身份牌」renders inside the panel「房间设置」');
  });

  const STRATEGY_TEST_ID = 'strategy-panel';

  function Strategy({
    open,
    onExitComplete,
  }: {
    readonly open: boolean;
    readonly onExitComplete: () => void;
  }) {
    return (
      <PanelOrSubpage
        open={open}
        title="狼王守卫 · 攻略"
        testId={STRATEGY_TEST_ID}
        height="expandable"
        unsavedChanges={null}
        onClose={vi.fn()}
        onExitComplete={onExitComplete}
        closeLabel="关闭攻略"
        footer={null}
      >
        攻略内容
      </PanelOrSubpage>
    );
  }

  it('PanelOrSubpage is a panel on a page', () => {
    render(<Strategy open onExitComplete={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: '狼王守卫 · 攻略' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '关闭攻略' })).toBeInTheDocument();
    expect(screen.getByTestId(STRATEGY_TEST_ID)).toHaveTextContent('攻略内容');
  });

  it('PanelOrSubpage is a subpage inside a panel, released at once when it closes', async () => {
    const onExitComplete = vi.fn();
    const { rerender } = render(
      <PanelDialog
        open
        title="狼人杀玩法"
        height="expandable"
        unsavedChanges={null}
        onClose={vi.fn()}
        footer={null}
      >
        <Strategy open onExitComplete={onExitComplete} />
      </PanelDialog>,
    );
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(await screen.findByRole('heading', { name: '狼王守卫 · 攻略' })).toBeVisible();
    expect(screen.getByRole('button', { name: '返回' })).toBeInTheDocument();
    // The test ID lands on the subpage section itself, the section its heading opens.
    const subpage = screen.getByTestId(STRATEGY_TEST_ID);
    expect(sectionByHeading(screen, { level: 2, name: '狼王守卫 · 攻略' })).toBe(subpage);
    expect(subpage.tagName).toBe('SECTION');
    expect(subpage).toHaveTextContent('攻略内容');
    rerender(
      <PanelDialog
        open
        title="狼人杀玩法"
        height="expandable"
        unsavedChanges={null}
        onClose={vi.fn()}
        footer={null}
      >
        <Strategy open={false} onExitComplete={onExitComplete} />
      </PanelDialog>,
    );
    await waitFor(() => expect(onExitComplete).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: '狼王守卫 · 攻略' })).toBeNull();
  });

  it('PanelOrSubpage reports an exit only after a subpage that was shown is gone', async () => {
    const onExitComplete = vi.fn();
    const inPanel = (open: boolean) => (
      <PanelDialog
        open
        title="狼人杀玩法"
        height="expandable"
        unsavedChanges={null}
        onClose={vi.fn()}
        footer={null}
      >
        <Strategy open={open} onExitComplete={onExitComplete} />
      </PanelDialog>
    );
    const { rerender } = render(inPanel(false));
    await screen.findByRole('dialog', { name: '狼人杀玩法' });
    expect(onExitComplete).not.toHaveBeenCalled();
    rerender(inPanel(true));
    expect(await screen.findByRole('heading', { name: '狼王守卫 · 攻略' })).toBeVisible();
    expect(onExitComplete).not.toHaveBeenCalled();
    rerender(inPanel(false));
    await waitFor(() => expect(onExitComplete).toHaveBeenCalledOnce());
  });
});

describe('a sheet that cannot close', () => {
  it('fails fast when docked to the bottom edge, where it would be dragged', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <PanelDialog
          open
          title="分队"
          height="fit"
          unsavedChanges={null}
          onClose={null}
          footer={null}
        >
          内容
        </PanelDialog>,
      ),
    ).toThrow('BottomSheet「分队」has no onClose with layout "sheet"');
  });
});

describe('a closing backdrop', () => {
  it('keeps taking presses while it fades, over the inline none zag sets', async () => {
    // Vitest loads no stylesheet; jsdom cascades one put in the document (important rules over
    // inline styles too). zag's drawer writes `pointer-events: none` inline on a closing backdrop,
    // which would let a double tap reach the page; the shell's rule keeps it taking presses.
    const sheet = document.createElement('style');
    sheet.textContent = readFileSync(join(import.meta.dirname, '../AppDialog.css'), 'utf8');
    document.head.append(sheet);
    const closing: { readonly inline: string; readonly computed: string }[] = [];
    const observer = new MutationObserver(() => {
      for (const backdrop of document.querySelectorAll<HTMLElement>(
        ".app-dialog-backdrop[data-state='closed']",
      )) {
        closing.push({
          inline: backdrop.style.pointerEvents,
          computed: getComputedStyle(backdrop).pointerEvents,
        });
      }
    });
    const panel = (open: boolean) => (
      <PanelDialog
        open={open}
        title="骰盅"
        height="fit"
        unsavedChanges={null}
        onClose={vi.fn()}
        footer={null}
      >
        内容
      </PanelDialog>
    );
    try {
      const { rerender } = render(panel(true));
      await screen.findByRole('dialog', { name: '骰盅' });
      observer.observe(document.body, { subtree: true, attributes: true, childList: true });
      rerender(panel(false));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: '骰盅' })).toBeNull());
    } finally {
      observer.disconnect();
      sheet.remove();
    }
    expect(closing).not.toHaveLength(0);
    expect(closing).toEqual(closing.map(() => ({ inline: 'none', computed: 'auto' })));
  });
});

describe('an expandable sheet on a phone', () => {
  /** A phone screen; the docked expandable sheet is laid out at its full height. */
  const PHONE = { width: 390, height: 844 } as const;
  /** The rest point the sheet opens at: three quarters of the screen. */
  const REST_FRACTION = 0.75;
  const REST_OFFSET = `${PHONE.height * (1 - REST_FRACTION)}px`;

  function setViewport(width: number) {
    for (const [key, value] of [
      ['clientWidth', width],
      ['clientHeight', PHONE.height],
    ] as const) {
      Object.defineProperty(document.documentElement, key, { configurable: true, value });
    }
  }

  /** A phone turned back from landscape, or a foldable folded: the sheet now docks. */
  function narrowToPhone() {
    setViewport(PHONE.width);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
  }

  beforeEach(() => {
    setViewport(PHONE.width);
    // jsdom has no layout: the content box zag measures is the full-height sheet. Pins
    // `patches/@zag-js__drawer@1.47.0.patch`: zag reads the content's layout size (offsetWidth /
    // offsetHeight), not its transformed rect, which mid-entrance carries float noise into every
    // snap offset (110.00006px for 110px).
    const layoutSize = (dimension: 'offsetWidth' | 'offsetHeight', sheet: number) => {
      const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, dimension);
      if (own?.get === undefined) throw new Error(`[FAIL-FAST] jsdom has no ${dimension} getter`);
      const measure: (this: HTMLElement) => number = own.get;
      vi.spyOn(HTMLElement.prototype, dimension, 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.dataset.part === 'content' ? sheet : measure.call(this);
      });
    };
    layoutSize('offsetWidth', PHONE.width);
    layoutSize('offsetHeight', PHONE.height);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(document.documentElement, 'clientWidth');
    Reflect.deleteProperty(document.documentElement, 'clientHeight');
  });

  function Records({ initiallyOpen }: { readonly initiallyOpen: boolean }) {
    const [isOpen, setIsOpen] = useState(initiallyOpen);
    return (
      <>
        <button type="button" onClick={() => setIsOpen(true)}>
          对局记录
        </button>
        <PanelDialog
          open={isOpen}
          title="对局记录"
          height="expandable"
          unsavedChanges={null}
          onClose={() => setIsOpen(false)}
          testId="panel-dialog"
          footer={null}
        >
          内容
        </PanelDialog>
      </>
    );
  }

  const snapOffset = (content: HTMLElement) =>
    content.style.getPropertyValue('--drawer-snap-point-offset-y');

  /** Drags the grabber from the sheet's top edge to the top of the screen. */
  async function dragToTop(content: HTMLElement) {
    const grabber = content.querySelector('.bottom-sheet-grabber');
    if (grabber === null) throw new Error('dragToTop: the sheet has no grabber');
    const clientX = PHONE.width / 2;
    const top = PHONE.height * (1 - REST_FRACTION);
    const user = userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
    await user.pointer([
      { keys: '[MouseLeft>]', target: grabber, coords: { clientX, clientY: top } },
      { target: grabber, coords: { clientX, clientY: top - 20 } },
      { target: grabber, coords: { clientX, clientY: top / 2 } },
      { target: grabber, coords: { clientX, clientY: 0 } },
      { keys: '[/MouseLeft]', target: grabber, coords: { clientX, clientY: 0 } },
    ]);
  }

  /** Closes the open sheet, waits for its exit, and opens it again. */
  async function closeAndReopen() {
    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    await waitFor(() => expect(screen.queryByTestId('panel-dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: '对局记录' }));
    return screen.findByTestId('panel-dialog');
  }

  it('opens at three quarters, is dragged up to full height, and opens at three quarters again', async () => {
    render(<Records initiallyOpen />);
    const content = screen.getByTestId('panel-dialog');
    await waitFor(() => expect(snapOffset(content)).toBe(REST_OFFSET));
    expect(content).not.toHaveAttribute('data-expanded');

    await dragToTop(content);
    await waitFor(() => expect(snapOffset(content)).toBe('0px'));
    expect(content).toHaveAttribute('data-expanded', '');

    const reopened = await closeAndReopen();
    await waitFor(() => expect(snapOffset(reopened)).toBe(REST_OFFSET));
    expect(reopened).not.toHaveAttribute('data-expanded');
  });

  it('opens at three quarters again after a drag to full height and a close by Escape', async () => {
    const user = userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
    render(<Records initiallyOpen />);
    const content = screen.getByTestId('panel-dialog');
    await waitFor(() => expect(snapOffset(content)).toBe(REST_OFFSET));
    await dragToTop(content);
    await waitFor(() => expect(snapOffset(content)).toBe('0px'));

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('panel-dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: '对局记录' }));
    const reopened = await screen.findByTestId('panel-dialog');
    await waitFor(() => expect(snapOffset(reopened)).toBe(REST_OFFSET));
  });

  it('opens at three quarters again after it first mounted as a card from SHEET_DOCK_MAX_VIEWPORT', async () => {
    setViewport(SHEET_DOCK_MAX_VIEWPORT);
    render(<Records initiallyOpen={false} />);
    narrowToPhone();
    fireEvent.click(screen.getByRole('button', { name: '对局记录' }));
    const content = await screen.findByTestId('panel-dialog');
    await waitFor(() => expect(snapOffset(content)).toBe(REST_OFFSET));

    const reopened = await closeAndReopen();
    await waitFor(() => expect(snapOffset(reopened)).toBe(REST_OFFSET));
  });

  it('opens at three quarters again after it was open as a card and the screen narrowed', async () => {
    setViewport(SHEET_DOCK_MAX_VIEWPORT);
    render(<Records initiallyOpen />);
    const content = screen.getByTestId('panel-dialog');
    expect(content).toHaveAttribute('data-placement', 'center');
    narrowToPhone();
    await waitFor(() => expect(snapOffset(content)).toBe(REST_OFFSET));

    const reopened = await closeAndReopen();
    await waitFor(() => expect(snapOffset(reopened)).toBe(REST_OFFSET));
  });
});
