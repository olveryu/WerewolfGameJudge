/** AlertHost: alerts replace each other on one dialog surface; a closing alert fades out whole. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { TESTIDS } from '@/testids';
import { alertStore, dismissAlert, showAlert } from '@/utils/alert';
import { showConfirmAlert, showDestructiveAlert } from '@/utils/alertPresets';

import { AlertHost } from '../AlertHost';

/** The dialog surface's exit animation (`AppDialog.css`); jsdom loads no stylesheet. */
const EXIT_ANIMATION = 'app-dialog-pop-out';

/**
 * Gives the closed dialog surface a running exit animation, so presence holds the closed card
 * mounted until the test ends the animation, as a browser does for the length of the exit.
 */
function playDialogExits(): void {
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const styles = computed(element, pseudo);
    if (!(element instanceof HTMLElement) || element.dataset.part !== 'content') return styles;
    const isExiting = () => element.dataset.state === 'closed';
    Object.defineProperty(styles, 'animationName', {
      get: () => (isExiting() ? EXIT_ANIMATION : 'none'),
    });
    Object.defineProperty(styles, 'animationDuration', {
      get: () => (isExiting() ? '120ms' : '0s'),
    });
    return styles;
  });
}

/** Presence reads the exit animation on the next frame. */
async function nextFrame(): Promise<void> {
  await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
}

async function openThenDismiss(title: string): Promise<{
  readonly content: HTMLElement;
  readonly title: HTMLElement;
}> {
  act(() =>
    showAlert(title, '说明', {
      kind: 'confirm',
      confirm: { label: '知道了', onPress: () => undefined },
    }),
  );
  const content = await screen.findByTestId(TESTIDS.alertModal);
  const titleNode = screen.getByTestId(TESTIDS.alertTitle);
  const generation = alertStore.getSnapshot()?.generation;
  if (generation === undefined) throw new Error('Expected an open alert');
  act(() => dismissAlert(generation));
  await nextFrame();
  return { content, title: titleNode };
}

describe('AlertHost', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    const open = alertStore.getSnapshot();
    if (open !== null) act(() => dismissAlert(open.generation));
  });

  it('exposes the active alert generation for scoped dismissal', () => {
    let shownGeneration: number | null = null;
    act(() =>
      showConfirmAlert('确认操作', '继续吗？', vi.fn(), {
        onShown: (generation) => {
          shownGeneration = generation;
        },
      }),
    );

    expect(shownGeneration).toBe(alertStore.getSnapshot()?.generation);
    const generation = shownGeneration;
    if (generation === null) throw new Error('Expected an active confirmation');
    act(() => dismissAlert(generation));
    expect(alertStore.getSnapshot()).toBeNull();
  });

  it('keeps a destructive alert red through the closing wrapper', async () => {
    render(<AlertHost />);
    act(() => showDestructiveAlert('删除授权', '不可撤销。', '删除', vi.fn()));
    const key = await screen.findByRole('button', { name: '删除' });
    expect(key).toHaveAttribute('data-variant', 'danger');
    expect(key).not.toHaveAttribute('data-tone');
  });

  it('keeps the dialog content node when a newer alert replaces an open one', async () => {
    render(<AlertHost />);
    act(() =>
      showAlert('确认查验', '查验 1号？', {
        kind: 'confirm',
        confirm: { label: '确定', onPress: () => undefined },
      }),
    );
    const firstContent = await screen.findByTestId(TESTIDS.alertModal);
    const firstTitle = screen.getByTestId(TESTIDS.alertTitle);

    const onAcknowledge = vi.fn();
    act(() =>
      showAlert('查验结果：1号是好人', '好人', {
        kind: 'confirm',
        confirm: { label: '知道了', onPress: onAcknowledge },
      }),
    );

    // The open dialog registered this node as its pointer-interactive layer; a remounted node
    // would sit under the inert body and swallow no clicks.
    expect(screen.getByTestId(TESTIDS.alertModal)).toBe(firstContent);
    // The body is per alert: the replaced alert's nodes detach, so a captured title or button
    // can never act on the newer alert (the e2e alert driver relies on this).
    expect(firstTitle.isConnected).toBe(false);
    expect(screen.getByTestId(TESTIDS.alertTitle)).toHaveTextContent('查验结果：1号是好人');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(onAcknowledge).toHaveBeenCalledTimes(1);
  });

  it('fades out with the closed alert on the card, never an emptied one', async () => {
    playDialogExits();
    render(<AlertHost />);
    const { content, title } = await openThenDismiss('第一条');

    // Still exiting: the card is mounted and closed.
    expect(content.isConnected).toBe(true);
    expect(content).toHaveAttribute('data-state', 'closed');
    // Closing remounts nothing: the closed alert's own nodes and text stay on the card.
    expect(title.isConnected).toBe(true);
    expect(title).toHaveTextContent('第一条');
    expect(content).toHaveAccessibleName('第一条');
    expect(content).toHaveTextContent('说明');
    expect(content.querySelectorAll('button')).toHaveLength(1);
    // The closing card holds no open alert: the surface keeps its test id, the alert's parts drop
    // theirs, which the e2e alert driver reads as an alert closing.
    expect(screen.getByTestId(TESTIDS.alertModal)).toBe(content);
    expect(screen.queryByTestId(TESTIDS.alertTitle)).toBeNull();
    expect(screen.queryByTestId(TESTIDS.alertMessage)).toBeNull();
    expect(screen.queryByTestId(TESTIDS.alertButton(0))).toBeNull();

    fireEvent.animationEnd(content, { animationName: EXIT_ANIMATION });
    await waitFor(() => expect(content.isConnected).toBe(false));
  });

  it('remounts the whole card body for an alert shown while the last one exits', async () => {
    playDialogExits();
    render(<AlertHost />);
    const { content, title } = await openThenDismiss('第一条');
    expect(title.isConnected).toBe(true);

    act(() =>
      showAlert('第二条', undefined, {
        kind: 'confirm',
        confirm: { label: '确定', onPress: () => undefined },
      }),
    );

    expect(screen.getByTestId(TESTIDS.alertModal)).toBe(content);
    expect(title.isConnected).toBe(false);
    expect(screen.getByTestId(TESTIDS.alertTitle)).toHaveTextContent('第二条');
    expect(screen.queryByTestId(TESTIDS.alertMessage)).toBeNull();
  });
});
