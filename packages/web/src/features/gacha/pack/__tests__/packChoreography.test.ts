/** Card placement: the highest card lands last on top; every pack size has a layout. */
import { dealOrder, placeCards } from '../packChoreography';

describe('pack choreography', () => {
  it('deals lowest first, keeping the server order among equals', () => {
    expect(dealOrder(['rare', 'common', 'mythic', 'common', 'epic'])).toEqual([1, 3, 0, 4, 2]);
  });

  it('puts the highest card on top of a full pack', () => {
    const placement = placeCards(['common', 'common', 'legendary', 'rare', 'common']);
    expect(placement.top).toBe(2);
    expect(Math.max(...placement.layers)).toBe(placement.layers[2]);
    expect(new Set(placement.slots).size).toBe(5);
    expect(placement.scale).toBe(1);
  });

  it.each([2, 3, 4, 5])('lays out a %i-card pack in distinct slots', (count) => {
    const placement = placeCards(Array.from({ length: count }, () => 'common' as const));
    expect(new Set(placement.slots).size).toBe(count);
  });

  it('shrinks a replayed legacy ten-draw into two columns', () => {
    const placement = placeCards(Array.from({ length: 10 }, () => 'common' as const));
    expect(placement.scale).toBeLessThan(1);
    expect(new Set(placement.slots.map((slot) => `${slot.x},${slot.y}`)).size).toBe(10);
  });

  it('fails fast on a pack size with no layout', () => {
    expect(() => placeCards(['common'])).toThrow(/FAIL-FAST/);
    expect(() => placeCards(Array.from({ length: 11 }, () => 'common' as const))).toThrow(
      /FAIL-FAST/,
    );
  });
});
