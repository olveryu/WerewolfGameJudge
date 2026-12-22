/** Room task frame contract: no scrolling container, footer pinned, caps declared per game. */

import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';

import { RoomTaskFrame, useRoomTaskKeyboard } from '../RoomTaskFrame';

const { info, warn } = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn() }));
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  // Only info and warn are observed; every other level still goes to the real logger.
  return {
    ...actual,
    log: {
      ...actual.log,
      extend: (module: string) => ({ ...actual.log.extend(module), info, warn }),
    },
  };
});

const nextFrame = () =>
  act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

/** Reads the frame's keyboard state from inside its body. */
function KeyboardProbe() {
  return <output data-testid="keyboard">{String(useRoomTaskKeyboard())}</output>;
}

function renderFrame(body: ReactNode = <p>任务内容</p>) {
  return render(
    <RoomTaskFrame gameType="decrypto" header={<h2>任务标题</h2>} footer={null} maxWidth={430}>
      {body}
    </RoomTaskFrame>,
  );
}

describe('RoomTaskFrame', () => {
  it('renders header, body and footer', () => {
    render(
      <RoomTaskFrame
        gameType="decrypto"
        header={<h2>任务标题</h2>}
        footer={<p>底部操作</p>}
        maxWidth={430}
      >
        <textarea value="" readOnly aria-label="任务输入" />
        <p>任务内容</p>
      </RoomTaskFrame>,
    );
    expect(screen.getByText('任务标题')).toBeVisible();
    expect(screen.getByText('任务内容')).toBeVisible();
    expect(screen.getByText('底部操作')).toBeVisible();
    expect(screen.getByRole('textbox', { name: '任务输入' })).toBeVisible();
  });

  it('applies the test id, the game-declared max width and the inset', () => {
    render(
      <RoomTaskFrame
        gameType="decrypto"
        header={<h2>任务标题</h2>}
        footer={null}
        maxWidth={800}
        testId="task-frame"
        inset="wide"
      >
        <p>任务内容</p>
      </RoomTaskFrame>,
    );
    const column = screen.getByTestId('task-frame');
    expect(within(column).getByText('任务标题')).toBeVisible();
    expect(within(column).getByText('任务内容')).toBeVisible();
    expect(column).toHaveStyle({ maxWidth: '800px' });
    expect(column).toHaveClass('room-task-frame');
    expect(column).toHaveAttribute('data-inset', 'wide');
  });

  it('omits the footer wrapper when the footer is null', () => {
    const { container } = renderFrame();
    expect(container.querySelector('.room-task-frame-footer')).toBeNull();
    expect(screen.getByText('任务内容')).toBeVisible();
  });

  it('fails fast when the keyboard state is read outside a frame', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<KeyboardProbe />)).toThrow(
      '[FAIL-FAST] useRoomTaskKeyboard outside RoomTaskFrame',
    );
  });

  it('fails fast without a visual viewport', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(window, 'visualViewport', 'get').mockReturnValue(null);
    expect(() => renderFrame()).toThrow('[FAIL-FAST] window.visualViewport is unavailable');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });
});

describe('RoomTaskFrame keyboard state', () => {
  /** The visual viewport ends 300px above the frame's bottom, as an open keyboard or a zoom does. */
  beforeEach(() => {
    const viewport = window.visualViewport;
    if (viewport === null) throw new Error('test setup provides a visual viewport');
    vi.spyOn(viewport, 'height', 'get').mockReturnValue(500);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 390, height: 800 }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const keyboard = () => screen.getByTestId('keyboard');

  it('is closed while the viewport is covered without focus in a text entry (a pinch zoom)', () => {
    renderFrame(<KeyboardProbe />);
    expect(keyboard()).toHaveTextContent('false');
  });

  it('is open with focus in a text entry and stays closed for a radio', async () => {
    const user = userEvent.setup();
    renderFrame(
      <>
        <KeyboardProbe />
        <input type="radio" aria-label="蓝队" />
        <input aria-label="线索" />
      </>,
    );
    await user.click(screen.getByRole('radio', { name: '蓝队' }));
    expect(keyboard()).toHaveTextContent('false');
    await user.click(screen.getByRole('textbox', { name: '线索' }));
    expect(keyboard()).toHaveTextContent('true');
  });

  it('stays open while focus moves to another text entry in the frame, closes when it leaves', () => {
    render(
      <>
        <RoomTaskFrame gameType="decrypto" header={null} footer={null} maxWidth={430}>
          <KeyboardProbe />
          <input aria-label="1 号" />
          <textarea aria-label="2 号" />
        </RoomTaskFrame>
        <input aria-label="框外" />
      </>,
    );
    const first = screen.getByRole('textbox', { name: '1 号' });
    const second = screen.getByRole('textbox', { name: '2 号' });
    act(() => first.focus());
    expect(keyboard()).toHaveTextContent('true');
    act(() => second.focus());
    expect(keyboard()).toHaveTextContent('true');
    act(() => screen.getByRole('textbox', { name: '框外' }).focus());
    expect(keyboard()).toHaveTextContent('false');
    act(() => first.focus());
    act(() => first.blur());
    expect(keyboard()).toHaveTextContent('false');
  });
});

describe('RoomTaskFrame overflow log', () => {
  const height = { scroll: 400, client: 400 };

  beforeEach(() => {
    info.mockClear();
    warn.mockClear();
    height.scroll = 400;
    height.client = 400;
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('room-task-frame-body') ? height.scroll : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('room-task-frame-body') ? height.client : 0;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('warns once when the body overflows without the keyboard, tagged with the game', async () => {
    height.scroll = 460;
    const { rerender } = renderFrame(<p>第一段</p>);
    await nextFrame();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith('body overflow', {
      gameType: 'decrypto',
      overflowPx: 60,
      viewportHeight: window.innerHeight,
    });

    rerender(
      <RoomTaskFrame gameType="decrypto" header={<h2>任务标题</h2>} footer={null} maxWidth={430}>
        <p>第二段</p>
      </RoomTaskFrame>,
    );
    await nextFrame();
    expect(warn).toHaveBeenCalledOnce();
    expect(info).not.toHaveBeenCalled();
  });

  it('measures again when a node is added to the body', async () => {
    const { rerender } = renderFrame(<p>第一段</p>);
    await nextFrame();
    expect(warn).not.toHaveBeenCalled();

    height.scroll = 420;
    rerender(
      <RoomTaskFrame gameType="decrypto" header={<h2>任务标题</h2>} footer={null} maxWidth={430}>
        <p>第一段</p>
        <p>新增的一段</p>
      </RoomTaskFrame>,
    );
    await nextFrame();
    expect(warn).toHaveBeenCalledWith('body overflow', expect.objectContaining({ overflowPx: 20 }));
  });

  it('logs an overflow with the keyboard open once at info', async () => {
    const viewport = window.visualViewport;
    if (viewport === null) throw new Error('test setup provides a visual viewport');
    vi.spyOn(viewport, 'height', 'get').mockReturnValue(500);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 390, height: 800 }),
    );
    height.scroll = 430;
    renderFrame(<input aria-label="线索" />);
    await nextFrame();
    warn.mockClear();

    act(() => screen.getByRole('textbox', { name: '线索' }).focus());
    await nextFrame();
    expect(info).toHaveBeenCalledOnce();
    expect(info).toHaveBeenCalledWith('body overflow with keyboard', {
      gameType: 'decrypto',
      overflowPx: 30,
      viewportHeight: window.innerHeight,
    });
    expect(warn).not.toHaveBeenCalled();
  });
});
