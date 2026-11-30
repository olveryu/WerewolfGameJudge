/** PanelDialog: a dialog opened from a confirmation alert's action outlives that alert. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { AlertHost } from '@/components/AlertHost';
import { showConfirmAlert } from '@/utils/alertPresets';

import { PanelDialog } from '../PanelDialog';
import { SIDE_PANEL_MIN_VIEWPORT } from '../panelDialogSize';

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
      <PanelDialog title="词条详情" presentation="side" onClose={vi.fn()} footer={null}>
        内容
      </PanelDialog>,
    );
    expect(screen.getByRole('dialog', { name: '词条详情' })).toHaveAttribute('data-layout', 'side');
  });

  it('is the centred panel below it', () => {
    setViewportWidth(SIDE_PANEL_MIN_VIEWPORT - 1);
    render(
      <PanelDialog title="词条详情" presentation="side" onClose={vi.fn()} footer={null}>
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
      <PanelDialog title="设置" onClose={vi.fn()} footer={null}>
        内容
      </PanelDialog>,
    );
    expect(screen.getByRole('dialog', { name: '设置' })).toHaveAttribute('data-layout', 'centered');
  });
});

describe('PanelDialog', () => {
  it('does not render an empty footer when none is provided', () => {
    render(
      <PanelDialog title="详情" onClose={vi.fn()} footer={null}>
        内容
      </PanelDialog>,
    );
    expect(screen.getByRole('dialog').querySelector('footer')).toBeNull();
  });

  it('closes on Escape when explicitly allowed', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <PanelDialog title="设置" onClose={onClose} dismissOnEscape footer={null}>
        内容
      </PanelDialog>,
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it('plays the exit before it asks the caller to close', async () => {
    // jsdom loads no stylesheet: give the closed surface a running exit, as `AppDialog.css` does.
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
    const onClose = vi.fn();
    render(
      <PanelDialog title="设置" onClose={onClose} testId="panel-dialog" footer={null}>
        内容
      </PanelDialog>,
    );

    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    const content = await screen.findByTestId('panel-dialog');
    await waitFor(() => expect(content).toHaveAttribute('data-state', 'closed'));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.animationEnd(content, { animationName: 'app-dialog-pop-out' });
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    vi.restoreAllMocks();
  });

  it('does not close when the backdrop is pressed', () => {
    const onClose = vi.fn();
    render(
      <PanelDialog title="设置" onClose={onClose} footer={null}>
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
