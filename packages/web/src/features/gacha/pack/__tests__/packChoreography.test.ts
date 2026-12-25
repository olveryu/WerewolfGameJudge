/** Card placement: the highest card lands last on top of the 2-1-2 spread. */
import { dealOrder, placeCards } from '../packChoreography';

describe('pack choreography', () => {
  it('deals lowest first, keeping the server order among equals', () => {
    expect(dealOrder(['rare', 'common', 'mythic', 'common', 'epic'])).toEqual([1, 3, 0, 4, 2]);
  });

  it('puts the highest card on top of a pack, every card in its own slot', () => {
    const placement = placeCards(['common', 'common', 'legendary', 'rare', 'common']);
    expect(placement.top).toBe(2);
    expect(placement.slots[placement.top]).toMatchObject({ side: 'centre', row: 2 });
    expect(placement.order.map((index) => placement.slots[index]?.row)).toEqual([1, 1, 3, 3, 2]);
    expect(Math.max(...placement.layers)).toBe(placement.layers[2]);
    expect(new Set(placement.slots).size).toBe(5);
  });

  it('fails fast on anything but a full pack', () => {
    expect(() => placeCards(['common'])).toThrow(/FAIL-FAST/);
    expect(() => placeCards(Array.from({ length: 4 }, () => 'common' as const))).toThrow(
      /FAIL-FAST/,
    );
    expect(() => placeCards(Array.from({ length: 10 }, () => 'common' as const))).toThrow(
      /FAIL-FAST/,
    );
  });
});
