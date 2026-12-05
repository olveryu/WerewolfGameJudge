import { AVALON_BOARDS } from '@game-judge/game-engine/games/avalon/public';

import {
  getRevealPortrait,
  REVEAL_INK_EDGES,
} from '@/features/room/components/identityReveal/revealAssets';

import { getBoardRevealArtUrls, getRevealArt, getRevealCardPortrait } from '../revealArt';

describe('avalon reveal art', () => {
  it('sets the card on the identity’s side', () => {
    expect(getRevealArt('merlin').background.assetId).toBe('avalon-good');
    expect(getRevealArt('assassin').background.assetId).toBe('avalon-evil');
  });

  it('deals each identity’s own 1024px card portrait', () => {
    expect(getRevealCardPortrait('merlin')).toEqual(getRevealPortrait('avalon', 'merlin'));
    expect(getRevealCardPortrait('loyalServant')).toEqual(
      getRevealPortrait('avalon', 'loyalServant'),
    );
  });

  it('warms only the player-count board’s art and the shared ink discs, once each', () => {
    const roles = [...new Set(AVALON_BOARDS[5])];
    const urls = getBoardRevealArtUrls(5);
    expect(urls).toEqual([
      ...new Set(
        roles.flatMap((role) => [
          getRevealArt(role).lineart.url,
          getRevealArt(role).background.url,
        ]),
      ),
      ...roles.map((role) => getRevealCardPortrait(role).url),
      REVEAL_INK_EDGES.bloom.url,
      REVEAL_INK_EDGES.hole.url,
    ]);
    expect(urls).not.toContain(getRevealArt('oberon').lineart.url);
    expect(urls).not.toContain(getRevealCardPortrait('oberon').url);
  });

  it('fails fast for an id no role has and a player count no board has', () => {
    expect(() => getRevealArt('notARole')).toThrow('[FAIL-FAST]');
    expect(() => getRevealCardPortrait('notARole')).toThrow('[FAIL-FAST]');
    expect(() => getBoardRevealArtUrls(4)).toThrow('[FAIL-FAST]');
  });
});
