/**
 * The folded board card names as many key roles as its one row holds, counted from the row's own
 * measured width, and keeps room for the 「+N」 when roles are left over.
 */
import { fitKeyRoleChips } from '../BoardCard';
import { nextOpenBoard } from '../useBoardPickerScreenState';

/** The head row of a card at a 390px viewport, as the e2e/visual board picker draws it. */
const ROW_AT_390 = 292;

describe('fitKeyRoleChips', () => {
  it('names every key role when they all fit and none is left over', () => {
    expect(fitKeyRoleChips(ROW_AT_390, 5, 5)).toBe(5);
  });

  it('keeps room for 「+N」 when the roles do not all fit', () => {
    expect(fitKeyRoleChips(ROW_AT_390, 6, 6)).toBe(4);
    expect(fitKeyRoleChips(ROW_AT_390, 7, 7)).toBe(4);
  });

  it('keeps room for 「+N」 when a role held twice is left over', () => {
    expect(fitKeyRoleChips(ROW_AT_390, 5, 6)).toBe(4);
  });

  it('never names fewer than two, however narrow the row', () => {
    expect(fitKeyRoleChips(0, 6, 6)).toBe(2);
  });
});

describe('nextOpenBoard', () => {
  it('opening a card closes the one open before', () => {
    expect(nextOpenBoard('预女猎白', '狼王守卫', true)).toBe('狼王守卫');
  });

  it('closing the open card leaves none open', () => {
    expect(nextOpenBoard('狼王守卫', '狼王守卫', false)).toBeNull();
  });

  it('closing a card that is no longer the open one changes nothing', () => {
    expect(nextOpenBoard('狼王守卫', '预女猎白', false)).toBe('狼王守卫');
  });
});
