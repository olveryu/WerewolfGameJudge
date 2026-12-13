import {
  countDrawingReactions,
  DRAWING_REACTION_LABELS,
  DRAWING_REACTION_TYPES,
} from '../drawingReactions';

describe('drawingReactions', () => {
  it('counts every type, zero included', () => {
    expect(countDrawingReactions([])).toEqual({ flower: 0, egg: 0, tomato: 0 });
    expect(countDrawingReactions(['egg', 'flower', 'egg'])).toEqual({
      flower: 1,
      egg: 2,
      tomato: 0,
    });
  });

  it('labels every type', () => {
    expect(DRAWING_REACTION_TYPES.map((type) => DRAWING_REACTION_LABELS[type])).toEqual([
      '鲜花',
      '鸡蛋',
      '番茄',
    ]);
  });
});
