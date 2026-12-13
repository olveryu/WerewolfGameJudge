import { seatSource, seatViewModel } from '@/test-utils/roomSeat';

import { toRankingAvatar } from '../rankingAvatar';
import { getRoomOccupantAvatarSeed } from '../RoomOccupant';

describe('toRankingAvatar', () => {
  it('reads the seated player the same way as the seat tile', () => {
    const plain = seatViewModel(0);
    const uploaded = seatViewModel(1, {
      player: {
        occupant: { kind: 'human', userId: 'user-1' },
        displayName: '阿杰',
        avatarUrl: 'https://example.test/a.png',
        isAnonymous: false,
      },
    });
    const source = seatSource([plain, uploaded]);
    if (plain.player === null) throw new Error('fixture seat 0 must be occupied');
    expect(toRankingAvatar(source, 0, 'drawguess')).toEqual({
      seed: getRoomOccupantAvatarSeed(plain.player.occupant),
      url: null,
    });
    expect(toRankingAvatar(source, 1, 'drawguess').url).toBe('https://example.test/a.png');
  });

  it('fails fast on an empty seat', () => {
    const source = seatSource([seatViewModel(0, { player: null })]);
    expect(() => toRankingAvatar(source, 0, 'spotmatch')).toThrow(
      '[FAIL-FAST] ranking(avatar:spotmatch): seat 0 has no player',
    );
  });
});
