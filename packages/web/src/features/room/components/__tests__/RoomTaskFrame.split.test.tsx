/** Room task frame arrangement: only a canvas task splits, and only a split frame has an aside. */
import { render, screen } from '@testing-library/react';

import type { WindowArrangement } from '@/theme/windowClass';

import { RoomTaskFrame } from '../RoomTaskFrame';

const arrangement = vi.hoisted(() => {
  const state: { current: WindowArrangement } = { current: 'column' };
  return state;
});
vi.mock('@/theme/windowClass', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/theme/windowClass')>();
  return { ...actual, useWindowArrangement: () => arrangement.current };
});

function renderFrame(body: 'content' | 'canvas', aside: string | null = null) {
  render(
    <RoomTaskFrame
      gameType="drawguess"
      header={<h2>任务标题</h2>}
      footer={<p>底部操作</p>}
      maxWidth={430}
      testId="frame"
      body={body}
      aside={aside === null ? null : <p>{aside}</p>}
    >
      <p>画布</p>
    </RoomTaskFrame>,
  );
  return screen.getByTestId('frame');
}

describe('RoomTaskFrame arrangement', () => {
  afterEach(() => {
    arrangement.current = 'column';
  });

  it('a canvas task splits in a split window, its aside shown and no width cap', () => {
    arrangement.current = 'split';
    const frame = renderFrame('canvas', '猜词记录');
    expect(frame.dataset.arrangement).toBe('split');
    expect(frame.style.maxWidth).toBe('');
    expect(screen.getByText('猜词记录')).toBeVisible();
  });

  it('a content task keeps the column in a split window', () => {
    arrangement.current = 'split';
    const frame = renderFrame('content');
    expect(frame.dataset.arrangement).toBe('column');
    expect(frame.style.maxWidth).toBe('430px');
  });

  it('a canvas task keeps the column in a column window', () => {
    expect(renderFrame('canvas').dataset.arrangement).toBe('column');
  });

  it('fails fast on an aside outside a split canvas task', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderFrame('canvas', '猜词记录')).toThrow(
      '[FAIL-FAST] RoomTaskFrame aside outside a split canvas task',
    );
  });
});
