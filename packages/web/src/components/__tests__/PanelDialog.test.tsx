/**
 * PanelDialog: a dialog opened from a confirmation alert's action outlives that alert; its
 * placement per width and presentation; a form asks before discarding edits; a pushed subpage; a
 * panel's own tab bar sits in the fixed tab row outside the scrolling body.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { useState } from 'react';

import { AlertHost } from '@/components/AlertHost';
import { showConfirmAlert } from '@/utils/alertPresets';

import { InfoSheet } from '../InfoSheet';
import { PanelDialog, PanelDialogTabBar, PanelSubpage } from '../PanelDialog';
import { SHEET_DOCK_MAX_VIEWPORT, SIDE_PANEL_MIN_VIEWPORT } from '../sheetSize';
import { TabList, TabPanel, Tabs } from '../Tabs';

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
          height={{ kind: 'expandable' }}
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
        height={{ kind: 'expandable' }}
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

describe('PanelDialog', () => {
  it('does not render an empty footer when none is provided', () => {
    render(
      <PanelDialog height={{ kind: 'fit' }} open title="详情" onClose={vi.fn()} footer={null}>
        内容
      </PanelDialog>,
    );
    expect(screen.getByRole('dialog').querySelector('footer')).toBeNull();
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <PanelDialog height={{ kind: 'fit' }} open title="设置" onClose={onClose} footer={null}>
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
            height={{ kind: 'fit' }}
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
  });

  /** zag listens for outside presses a tick after mount and ignores presses in the content box. */
  async function pressOutside() {
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    const user = userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
    await user.pointer({
      keys: '[MouseLeft]',
      target: document.body,
      coords: { clientX: 200, clientY: 200 },
    });
  }

  it('closes on a press outside it', async () => {
    const onClose = vi.fn();
    render(
      <PanelDialog height={{ kind: 'fit' }} open title="设置" onClose={onClose} footer={null}>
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
        height={{ kind: 'fit' }}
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
    <PanelDialog height={{ kind: 'fit' }} open title="公告与反馈" onClose={vi.fn()} footer={null}>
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
        height={{ kind: 'fit' }}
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
        <PanelDialog height={{ kind: 'fit' }} open title="对局记录" onClose={vi.fn()} footer={null}>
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

describe('TabList in a panel body', () => {
  it('fails fast unless it declares one section of the content', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <PanelDialog height={{ kind: 'fit' }} open title="设置" onClose={vi.fn()} footer={null}>
          <Tabs value="a" onValueChange={vi.fn()}>
            <TabList label="分类" variant="underline" items={[{ value: 'a', label: '甲' }]} />
          </Tabs>
        </PanelDialog>,
      ),
    ).toThrow('TabList "分类" is in a PanelDialog body');
  });

  it('stays in place in the body with scope="section"', () => {
    render(
      <PanelDialog height={{ kind: 'fit' }} open title="设置" onClose={vi.fn()} footer={null}>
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
      <PanelDialog height={{ kind: 'fit' }} open title="设置" onClose={vi.fn()} footer={null}>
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
          height={{ kind: 'full', unsavedChanges: { isDirty, isSubmitting } }}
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
    const onClose = vi.fn();
    render(<Form isDirty={false} isSubmitting={false} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    expect(onClose).toHaveBeenCalledOnce();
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

  it('stays open while a save is in flight', () => {
    const onClose = vi.fn();
    render(<Form isDirty isSubmitting onClose={onClose} />);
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
        height={{ kind: 'full', unsavedChanges: null }}
        onClose={onClose}
        footer={<button type="button">保存</button>}
      >
        <button type="button" onClick={() => setIsPickerOpen(true)}>
          {board}
        </button>
        {isPickerOpen && (
          <PanelSubpage title="选择板子" onBack={() => setIsPickerOpen(false)} footer={null}>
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
        <PanelSubpage title="选择板子" onBack={vi.fn()} footer={null}>
          内容
        </PanelSubpage>,
      ),
    ).toThrow('PanelSubpage renders only inside a PanelDialog');
  });
});
