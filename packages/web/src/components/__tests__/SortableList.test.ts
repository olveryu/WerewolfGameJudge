import { droppedOrder } from '../SortableList';

// The drag itself needs layout and Web Animations, which jsdom does not implement; the decision
// a drop makes is pinned here.
describe('droppedOrder', () => {
  const before = ['a', 'b', 'c'];

  it('reports the new order of a drop elsewhere', () => {
    expect(droppedOrder(before, ['b', 'a', 'c'], false)).toEqual(['b', 'a', 'c']);
  });

  it('reports nothing for a canceled drag, even if the rows moved on the way', () => {
    expect(droppedOrder(before, ['b', 'a', 'c'], true)).toBeNull();
  });

  it('reports nothing for a drop in place', () => {
    expect(droppedOrder(before, ['a', 'b', 'c'], false)).toBeNull();
  });
});
