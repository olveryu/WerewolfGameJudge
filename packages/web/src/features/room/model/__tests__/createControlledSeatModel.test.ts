import { seatSource, seatViewModel } from '@/test-utils/roomSeat';

import { createControlledSeatModel } from '../createControlledSeatModel';

const release = vi.fn();

describe('createControlledSeatModel', () => {
  it('exposes the active seat and release without carrying the player name', () => {
    expect(
      createControlledSeatModel({
        controlledSeat: 0,
        seatSource: seatSource([seatViewModel(0, { isBot: true })]),
        release,
        gameName: 'Test',
      }),
    ).toEqual({ seat: 0, onRelease: release });
  });

  it('returns null when no seat is being controlled', () => {
    expect(
      createControlledSeatModel({
        controlledSeat: null,
        seatSource: seatSource([]),
        release,
        gameName: 'Test',
      }),
    ).toBeNull();
  });

  it.each([
    seatViewModel(0, { player: null }),
    seatViewModel(0),
    seatViewModel(1, { isBot: true }),
  ])('rejects an empty, human or mismatched seat: %o', (seat) => {
    expect(() =>
      createControlledSeatModel({
        controlledSeat: 0,
        seatSource: seatSource([seat]),
        release,
        gameName: 'Test',
      }),
    ).toThrow('Controlled Test seat 0 has no matching bot');
  });
});
