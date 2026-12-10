/**
 * The four overlay purpose components (docs/DESIGN.md「浮层」): how each ends, what each lets the
 * user dismiss, and nested overlays closing one layer at a time.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { useState } from 'react';

import { DecisionDialog } from '../DecisionDialog';
import { InfoSheet } from '../InfoSheet';
import { PanelDialog, PanelSubpage } from '../PanelDialog';
import { PickerSheet } from '../PickerSheet';

/** zag starts listening for outside presses a tick after a dialog mounts. */
function settle() {
  return new Promise((resolve) => setTimeout(resolve, 50));
}

function setup() {
  // A modal dialog sets `pointer-events: none` on the page; a real outside press still lands.
  return userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
}

async function pressOutside(user: ReturnType<typeof setup>) {
  await settle();
  // zag ignores a press inside the content's box; jsdom boxes are all at the origin.
  await user.pointer({
    keys: '[MouseLeft]',
    target: document.body,
    coords: { clientX: 200, clientY: 200 },
  });
  await settle();
}

describe('DecisionDialog', () => {
  it('draws its keys as the last row', () => {
    render(
      <DecisionDialog
        open
        onClose={vi.fn()}
        title="确认离开？"
        testId="decision"
        actions={{
          kind: 'keys',
          keys: {
            kind: 'confirm',
            size: 'md',
            danger: true,
            dismiss: { label: '取消', onPress: vi.fn() },
            confirm: { label: '离开', onPress: vi.fn() },
          },
        }}
      >
        <p>内容</p>
      </DecisionDialog>,
    );
    const card = screen.getByTestId('decision');
    expect(card).toHaveAttribute('data-ends', 'keys');
    expect(card.lastElementChild).toHaveTextContent('取消离开');
  });

  it('draws no keys for an ending that comes on its own', () => {
    render(
      <DecisionDialog
        open
        onClose={null}
        title="结果"
        testId="decision"
        actions={{ kind: 'auto', reason: 'Advances on its countdown.' }}
      >
        <p>3 秒后继续</p>
      </DecisionDialog>,
    );
    expect(screen.getByTestId('decision')).toHaveAttribute('data-ends', 'auto');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('cannot be dismissed by Escape or an outside press when onClose is null', async () => {
    const user = setup();
    render(
      <DecisionDialog
        open
        onClose={null}
        title="结果"
        testId="decision"
        actions={{ kind: 'auto', reason: 'Advances on its countdown.' }}
      >
        <p>内容</p>
      </DecisionDialog>,
    );
    await user.keyboard('{Escape}');
    await pressOutside(user);
    expect(screen.getByTestId('decision')).toBeInTheDocument();
  });

  it('requires a stated ending', () => {
    const missing = (
      // @ts-expect-error A decision card without `actions` has no way out written down.
      <DecisionDialog open onClose={null} title="t">
        {null}
      </DecisionDialog>
    );
    const empty = (
      <DecisionDialog
        open
        onClose={null}
        title="t"
        // @ts-expect-error A keys ending names its keys: no spec without a confirm or a dismiss.
        actions={{ kind: 'keys', keys: { size: 'md' } }}
      >
        {null}
      </DecisionDialog>
    );
    expect([missing, empty]).toHaveLength(2);
  });
});

describe.each([
  [
    'PickerSheet',
    (onClose: () => void) => (
      <PickerSheet open title="详情" onClose={onClose}>
        内容
      </PickerSheet>
    ),
  ],
  [
    'InfoSheet',
    (onClose: () => void) => (
      <InfoSheet open title="详情" onClose={onClose}>
        内容
      </InfoSheet>
    ),
  ],
] as const)('%s', (_name, renderSheet) => {
  it.each(['Escape', 'outside'] as const)('closes on %s', async (way) => {
    const user = setup();
    const onClose = vi.fn();
    render(renderSheet(onClose));
    if (way === 'Escape') await user.keyboard('{Escape}');
    else await pressOutside(user);
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });
});

describe('PickerSheet confirm row', () => {
  it('draws the confirm as the primary key and the secondary as a ghost key', () => {
    render(
      <PickerSheet
        open
        title="筛选"
        onClose={vi.fn()}
        confirm={{
          label: '确认',
          disabled: false,
          press: { onPress: vi.fn() },
          secondary: { label: '清除筛选', onClick: vi.fn() },
        }}
      >
        选项
      </PickerSheet>,
    );
    expect(screen.getByRole('button', { name: '确认' })).toHaveAttribute('data-variant', 'primary');
    expect(screen.getByRole('button', { name: '清除筛选' })).toHaveAttribute(
      'data-variant',
      'ghost',
    );
  });

  it('takes no dismissal lock and no confirm tone', () => {
    const locked = (
      // @ts-expect-error A pick is always dismissible: there is no requireConfirmation.
      <PickerSheet open title="t" onClose={vi.fn()} requireConfirmation>
        选项
      </PickerSheet>
    );
    const toned = (
      <PickerSheet
        open
        title="t"
        onClose={vi.fn()}
        // @ts-expect-error The confirm key is always primary: it takes no tone.
        confirm={{ label: '确认', disabled: false, press: { onPress: vi.fn() }, tone: 'danger' }}
      >
        选项
      </PickerSheet>
    );
    expect([locked, toned]).toHaveLength(2);
  });

  it('takes the scrolling body only without a header', () => {
    const props = { open: true, title: '筛选', onClose: vi.fn(), children: '选项' };
    expectTypeOf(PickerSheet).toBeCallableWith({ ...props, body: { testId: 'body' } });
    expectTypeOf(PickerSheet).toBeCallableWith({
      ...props,
      header: { description: null, closeLabel: '关闭筛选' },
    });
    // @ts-expect-error A header already draws the scrolling body: `body` is for a headerless pick.
    expectTypeOf(PickerSheet).toBeCallableWith({
      ...props,
      header: { description: null, closeLabel: '关闭筛选' },
      body: { testId: 'body' },
    });
  });
});

describe('PickerSheet body', () => {
  it("draws a headerless pick's children in the sheet's scrolling body", () => {
    render(
      <PickerSheet open title="菜单" onClose={vi.fn()} body={{ testId: 'body' }}>
        <p>选项</p>
      </PickerSheet>,
    );
    const body = screen.getByTestId('body');
    expect(body).toHaveClass('bottom-sheet-body');
    expect(body).toContainElement(screen.getByText('选项'));
    expect(body).toHaveAttribute('data-has-footer', 'false');
  });

  it('leaves the home-indicator inset to the confirm row under the body', () => {
    render(
      <PickerSheet
        open
        title="菜单"
        onClose={vi.fn()}
        body={{ testId: 'body' }}
        confirm={{ label: '确认', disabled: false, press: { onPress: vi.fn() } }}
      >
        <p>选项</p>
      </PickerSheet>,
    );
    // BottomSheet.css: a body with a footer below gives up its bottom inset to the footer.
    expect(screen.getByTestId('body')).toHaveAttribute('data-has-footer', 'true');
  });
});

/**
 * A panel opening a pick over itself (settings → filter) and pushing a step inside itself (board
 * picker → strategy; a panel never opens a second panel).
 */
function NestedOverlays() {
  const [layer, setLayer] = useState<'none' | 'picker' | 'subpage'>('none');
  return (
    <PanelDialog
      open
      title="房间设置"
      onClose={vi.fn()}
      height="fit"
      unsavedChanges={null}
      footer={null}
    >
      <button type="button" onClick={() => setLayer('picker')}>
        筛选角色
      </button>
      <button type="button" onClick={() => setLayer('subpage')}>
        查看攻略
      </button>
      {layer === 'picker' && (
        <PickerSheet open title="筛选角色" onClose={() => setLayer('none')} testId="top">
          <span data-testid="top-content">选项</span>
        </PickerSheet>
      )}
      {layer === 'subpage' && (
        <PanelSubpage
          title="攻略"
          unsavedChanges={null}
          onBack={() => setLayer('none')}
          footer={null}
        >
          <span data-testid="top-content">攻略内容</span>
        </PanelSubpage>
      )}
    </PanelDialog>
  );
}

describe('nested overlays', () => {
  it.each(['筛选角色', '查看攻略'])(
    'close one layer at a time and return focus below (%s)',
    async (opener) => {
      const user = setup();
      render(<NestedOverlays />);
      await user.click(screen.getByRole('button', { name: opener }));
      expect(screen.getByTestId('top-content')).toBeInTheDocument();
      await settle();
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByTestId('top-content')).not.toBeInTheDocument());
      expect(screen.getByRole('dialog', { name: '房间设置' })).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole('button', { name: opener })).toHaveFocus());
    },
  );
});

/** jsdom loads no stylesheet: give a closed surface a running exit, as `AppDialog.css` does. */
function mockRunningExit() {
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const styles = computed(element, pseudo);
    if (!(element instanceof HTMLElement) || element.dataset.part !== 'content') return styles;
    const isExiting = () => element.dataset.state === 'closed';
    Object.defineProperty(styles, 'animationName', {
      get: () => (isExiting() ? 'app-dialog-slide-down' : 'none'),
    });
    Object.defineProperty(styles, 'animationDuration', {
      get: () => (isExiting() ? '200ms' : '0s'),
    });
    return styles;
  });
}

/** A pick the caller owns: confirming closes it the way the user's own dismissal does. */
function ControlledPicker({ onPicked }: { readonly onPicked: () => void }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setIsOpen(true)}>
        选择座位
      </button>
      <PickerSheet
        open={isOpen}
        title="选择座位"
        onClose={() => setIsOpen(false)}
        testId="picker"
        confirm={{
          label: '确认',
          disabled: false,
          press: {
            onPress: () => {
              onPicked();
              setIsOpen(false);
            },
          },
        }}
      >
        选项
      </PickerSheet>
    </>
  );
}

describe('controlled overlays', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('plays the exit when the caller closes a pick on confirm', async () => {
    mockRunningExit();
    const onPicked = vi.fn();
    const user = setup();
    render(<ControlledPicker onPicked={onPicked} />);
    expect(screen.queryByTestId('picker')).toBeNull();

    await user.click(screen.getByRole('button', { name: '选择座位' }));
    await user.click(screen.getByRole('button', { name: '确认' }));
    expect(onPicked).toHaveBeenCalledOnce();
    const surface = screen.getByTestId('picker');
    await waitFor(() => expect(surface).toHaveAttribute('data-state', 'closed'));
    // The presence reads the exit a frame after `open` clears, then waits for its end.
    await settle();
    expect(screen.getByTestId('picker')).toBe(surface);

    fireEvent.animationEnd(surface, { animationName: 'app-dialog-slide-down' });
    await waitFor(() => expect(screen.queryByTestId('picker')).toBeNull());
  });

  it('returns focus to its trigger after Escape', async () => {
    const user = setup();
    render(<ControlledPicker onPicked={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: '选择座位' }));
    expect(screen.getByRole('dialog', { name: '选择座位' })).toBeInTheDocument();
    await settle();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('picker')).toBeNull());
    await waitFor(() => expect(screen.getByRole('button', { name: '选择座位' })).toHaveFocus());
  });

  it('closes a controlled inner layer alone, leaving the outer one open', async () => {
    function ControlledNested() {
      const [isPickerOpen, setIsPickerOpen] = useState(false);
      return (
        <PanelDialog
          open
          title="房间设置"
          onClose={vi.fn()}
          height="fit"
          unsavedChanges={null}
          footer={null}
        >
          <button type="button" onClick={() => setIsPickerOpen(true)}>
            筛选角色
          </button>
          <PickerSheet
            open={isPickerOpen}
            title="筛选角色"
            onClose={() => setIsPickerOpen(false)}
            testId="top"
          >
            选项
          </PickerSheet>
        </PanelDialog>
      );
    }
    const user = setup();
    render(<ControlledNested />);
    await user.click(screen.getByRole('button', { name: '筛选角色' }));
    expect(screen.getByTestId('top')).toBeInTheDocument();
    await settle();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('top')).not.toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: '房间设置' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: '筛选角色' })).toHaveFocus());
  });
});
