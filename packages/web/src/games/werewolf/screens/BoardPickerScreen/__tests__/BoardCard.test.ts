/**
 * The folded board card names as many key roles as its one row holds, from the chips' measured
 * ends, and keeps room for the 「+N」 when roles are left over; the list keeps one card open.
 */
import { fitKeyRoleChips } from '../KeyRoleRow';
import { nextOpenBoard } from '../useBoardPickerScreenState';

/** Five chips ending where 3-, 3-, 4-, 3- and 5-character chips with a 4px gap end. */
const CHIP_ENDS = [54, 112, 182, 240, 322] as const;
/** The 「+N」 after any count: a 4px gap and a 20px marker. */
const restOf = (left: number) => (left > 0 ? 24 : 0);

describe('fitKeyRoleChips', () => {
  it('names every key role when they all fit and none is left over', () => {
    expect(fitKeyRoleChips(322, CHIP_ENDS, () => 0)).toBe(5);
  });

  it('keeps room for 「+N」 after the chips that fit', () => {
    // Seven special roles: a 「+N」 follows however many chips show.
    expect(fitKeyRoleChips(300, CHIP_ENDS, (shown) => restOf(7 - shown))).toBe(4);
    expect(fitKeyRoleChips(263, CHIP_ENDS, (shown) => restOf(7 - shown))).toBe(3);
  });

  it('keeps room for 「+N」 when a role held twice is left over', () => {
    expect(fitKeyRoleChips(322, CHIP_ENDS, (shown) => restOf(6 - shown))).toBe(4);
    expect(fitKeyRoleChips(346, CHIP_ENDS, (shown) => restOf(6 - shown))).toBe(5);
  });

  it('names no chip when not even one fits with its 「+N」', () => {
    expect(fitKeyRoleChips(60, CHIP_ENDS, (shown) => restOf(6 - shown))).toBe(0);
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
