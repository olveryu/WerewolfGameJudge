/**
 * PanelDialog: a dialog opened from a confirmation alert's action outlives that alert; the side
 * presentation; a panel's own tab bar sits in the fixed tab row outside the scrolling body.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { AlertHost } from '@/components/AlertHost';
import { showConfirmAlert } from '@/utils/alertPresets';

import { InfoSheet } from '../InfoSheet';
import { PanelDialog, PanelDialogTabBar } from '../PanelDialog';
import { SIDE_PANEL_MIN_VIEWPORT } from '../panelDialogSize';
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

describe('PanelDialog side presentation', () => {
  afterEach(() => {
    Reflect.deleteProperty(document.documentElement, 'clientWidth');
  });

  it('docks against the edge from SIDE_PANEL_MIN_VIEWPORT', () => {
    setViewportWidth(SIDE_PANEL_MIN_VIEWPORT);
    render(
      <PanelDialog open title="词条详情" presentation="side" onClose={vi.fn()} footer={null}>
        内容
      </PanelDialog>,
    );
    expect(screen.getByRole('dialog', { name: '词条详情' })).toHaveAttribute('data-layout', 'side');
  });

  it('is the centred panel below it', () => {
    setViewportWidth(SIDE_PANEL_MIN_VIEWPORT - 1);
    render(
      <PanelDialog open title="词条详情" presentation="side" onClose={vi.fn()} footer={null}>
        内容
      </PanelDialog>,
    );
    expect(screen.getByRole('dialog', { name: '词条详情' })).toHaveAttribute(
      'data-layout',
      'centered',
    );
  });

  it('stays centred at any width without the side presentation', () => {
    setViewportWidth(1280);
    render(
      <PanelDialog open title="设置" onClose={vi.fn()} footer={null}>
        内容
      </PanelDialog>,
    );
    expect(screen.getByRole('dialog', { name: '设置' })).toHaveAttribute('data-layout', 'centered');
  });
});

describe('PanelDialog', () => {
  it('does not render an empty footer when none is provided', () => {
    render(
      <PanelDialog open title="详情" onClose={vi.fn()} footer={null}>
        内容
      </PanelDialog>,
    );
    expect(screen.getByRole('dialog').querySelector('footer')).toBeNull();
  });

  it('closes on Escape when explicitly allowed', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <PanelDialog open title="设置" onClose={onClose} dismissOnEscape footer={null}>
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

  it('does not close when the backdrop is pressed', () => {
    const onClose = vi.fn();
    render(
      <PanelDialog open title="设置" onClose={onClose} footer={null}>
        内容
      </PanelDialog>,
    );
    const backdrop = document.querySelector('.app-dialog-backdrop');
    if (!(backdrop instanceof HTMLElement)) throw new Error('Missing panel-dialog backdrop');

    fireEvent.click(backdrop);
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
    <PanelDialog open title="公告与反馈" onClose={vi.fn()} footer={null}>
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
    expect(tabList.closest('.panel-dialog-body')).toBeNull();
    // Heading, then the tab row, then the body: the bar never scrolls with the content.
    expect(row?.previousElementSibling).toHaveClass('panel-dialog-header');
    expect(row?.nextElementSibling).toHaveClass('panel-dialog-body');
    expect(screen.getByText('日志正文').closest('.panel-dialog-body')).not.toBeNull();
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
      <PanelDialog open title="设置" testId="panel-dialog" onClose={vi.fn()} footer={null}>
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
        <PanelDialog open title="对局记录" onClose={vi.fn()} footer={null}>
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
        <PanelDialog open title="设置" onClose={vi.fn()} footer={null}>
          <Tabs value="a" onValueChange={vi.fn()}>
            <TabList label="分类" variant="underline" items={[{ value: 'a', label: '甲' }]} />
          </Tabs>
        </PanelDialog>,
      ),
    ).toThrow('TabList "分类" is in a PanelDialog body');
  });

  it('stays in place in the body with scope="section"', () => {
    render(
      <PanelDialog open title="设置" onClose={vi.fn()} footer={null}>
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
      screen.getByRole('tablist', { name: '阵营' }).closest('.panel-dialog-body'),
    ).not.toBeNull();
  });

  it('is free again in a dialog opened from the panel body', () => {
    render(
      <PanelDialog open title="设置" onClose={vi.fn()} footer={null}>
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
