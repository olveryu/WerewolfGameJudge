import { act, render, screen } from '@testing-library/react';

import { RoomTaskFrame } from '../RoomTaskFrame';

describe('RoomTaskFrame arrangement', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('moves details between the tools and side pane without replacing the drawing or draft', () => {
    const observers = new Map<Element, () => void>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly notify: () => void) {}
        observe(element: Element) {
          observers.set(element, this.notify);
        }
        disconnect() {}
      },
    );
    render(
      <RoomTaskFrame
        gameType="drawguess"
        body="canvas"
        header={null}
        aside={<p>猜词记录</p>}
        entry={<button>展开记录</button>}
        tools={(entry) => <div>{entry}</div>}
        footer={<input aria-label="猜词" />}
        testId="frame"
      >
        <canvas aria-label="画布" />
      </RoomTaskFrame>,
    );
    const canvas = screen.getByLabelText('画布');
    const input = screen.getByLabelText('猜词');
    const frame = screen.getByTestId('frame');
    const viewport = frame.closest('.room-task-viewport')!;
    const resize = (width: number, height: number) => {
      Object.defineProperties(viewport, {
        clientWidth: { configurable: true, value: width },
        clientHeight: { configurable: true, value: height },
      });
      act(() => observers.get(viewport)!());
    };
    resize(590, 340);
    expect(screen.getByText('展开记录')).toBeVisible();
    resize(720, 440);
    expect(frame.dataset.arrangement).toBe('split');
    expect(screen.getByText('猜词记录')).toBeVisible();
    expect(screen.getByLabelText('猜词')).toBe(input);
    expect(screen.queryByText('展开记录')).toBeNull();
    resize(720, 690);
    expect(frame.dataset.arrangement).toBe('column');
    expect(screen.getByText('展开记录')).toBeVisible();
    expect(screen.queryByText('猜词记录')).toBeNull();
    expect(screen.getByLabelText('画布')).toBe(canvas);
    expect(screen.getByLabelText('猜词')).toBe(input);
  });

  it('keeps reading tasks in a single column even when the available box is wide', () => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(900);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400);
    render(
      <RoomTaskFrame gameType="drawguess" header={null} footer={null} testId="frame">
        任务
      </RoomTaskFrame>,
    );
    expect(screen.getByTestId('frame').dataset.arrangement).toBe('column');
  });
});
