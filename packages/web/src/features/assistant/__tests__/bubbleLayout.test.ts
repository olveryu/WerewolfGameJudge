import {
  BUBBLE_MARGIN,
  BUBBLE_SIZE,
  clampToScreen,
  describeBubblePlace,
  getDefaultPosition,
  type ScreenBounds,
} from '../model/bubbleLayout';

const phone: ScreenBounds = {
  width: 390,
  height: 844,
  safeTop: 47,
  safeRight: 0,
  safeBottom: 34,
  safeLeft: 0,
};

describe('assistant bubble layout', () => {
  it('starts bottom right, a margin inside the safe area', () => {
    expect(getDefaultPosition(phone)).toEqual({
      x: 390 - BUBBLE_SIZE - BUBBLE_MARGIN,
      y: 844 - 34 - BUBBLE_SIZE - BUBBLE_MARGIN,
    });
  });

  it('lets the bubble sit flush with every safe-area edge', () => {
    expect(clampToScreen({ x: 0, y: 47 }, phone)).toEqual({ x: 0, y: 47 });
    expect(clampToScreen({ x: 390 - BUBBLE_SIZE, y: 844 - 34 - BUBBLE_SIZE }, phone)).toEqual({
      x: 390 - BUBBLE_SIZE,
      y: 844 - 34 - BUBBLE_SIZE,
    });
  });

  it('pulls a position from a larger screen or off the edge back inside the safe area', () => {
    expect(clampToScreen({ x: 900, y: 2000 }, phone)).toEqual({
      x: 390 - BUBBLE_SIZE,
      y: 844 - 34 - BUBBLE_SIZE,
    });
    expect(clampToScreen({ x: -40, y: 0 }, phone)).toEqual({ x: 0, y: 47 });
  });

  it('leaves every position inside the safe area exactly where it is', () => {
    for (const position of [
      { x: 10, y: 400 },
      { x: 200, y: 700 },
      { x: 300, y: 60 },
    ]) {
      expect(clampToScreen(position, phone)).toEqual(position);
    }
  });

  it('names the place on a 3×3 grid for the announcement', () => {
    expect(describeBubblePlace(getDefaultPosition(phone), phone)).toBe('右下方');
    expect(describeBubblePlace({ x: 0, y: 47 }, phone)).toBe('左上方');
    expect(describeBubblePlace({ x: 167, y: 420 }, phone)).toBe('中间');
    expect(describeBubblePlace({ x: 0, y: 420 }, phone)).toBe('左侧中间');
    expect(describeBubblePlace({ x: 167, y: 47 }, phone)).toBe('上方中间');
  });
});
