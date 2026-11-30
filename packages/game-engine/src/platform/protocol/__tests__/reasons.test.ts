import * as reasons from '../reasons';
import { isPlatformRoomReason, PLATFORM_ROOM_REASONS } from '../reasons';

describe('PLATFORM_ROOM_REASONS', () => {
  it('lists every REASON_* export exactly once', () => {
    const exported = Object.entries(reasons)
      .filter(([name]) => name.startsWith('REASON_'))
      .map(([, value]) => value);
    expect([...PLATFORM_ROOM_REASONS].sort()).toEqual([...exported].sort());
    expect(new Set(PLATFORM_ROOM_REASONS).size).toBe(PLATFORM_ROOM_REASONS.length);
  });

  it('recognises only platform codes', () => {
    expect(isPlatformRoomReason('seat_taken')).toBe(true);
    expect(isPlatformRoomReason('RATE_LIMITED')).toBe(false);
  });
});
