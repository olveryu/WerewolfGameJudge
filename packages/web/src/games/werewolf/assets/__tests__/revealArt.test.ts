import {
  getRevealPortrait,
  REVEAL_INK_EDGES,
} from '@/features/room/components/identityReveal/revealAssets';

import { getBoardRevealArtUrls, getRevealArt, getRevealCardPortrait } from '../revealArt';

describe('werewolf reveal art', () => {
  it('reveals a disguised seer exactly as the seer', () => {
    expect(() => getRevealArt('mirrorSeer')).toThrow('[FAIL-FAST]');
    expect(() => getRevealCardPortrait('mirrorSeer')).toThrow('[FAIL-FAST]');
    expect(() => getRevealCardPortrait('drunkSeer')).toThrow('[FAIL-FAST]');
    expect(getBoardRevealArtUrls(['mirrorSeer'])).toEqual(getBoardRevealArtUrls(['seer']));
    expect(getBoardRevealArtUrls(['drunkSeer'])).toEqual(getBoardRevealArtUrls(['seer']));
  });

  it('sets the card on the shown identity’s faction scene', () => {
    expect(getRevealArt('wolf').background.assetId).toBe('wolf');
    expect(getRevealArt('seer').background.assetId).toBe('god');
    expect(getRevealArt('villager').background.assetId).toBe('villager');
  });

  it('deals the shown identity’s own 1024px card portrait', () => {
    expect(getRevealCardPortrait('seer')).toEqual(getRevealPortrait('werewolf', 'seer'));
  });

  it('warms only the public board’s art and the shared ink discs, once each', () => {
    const wolf = getRevealArt('wolf');
    const seer = getRevealArt('seer');
    expect(getBoardRevealArtUrls(['wolf', 'seer', 'wolf'])).toEqual([
      wolf.lineart.url,
      wolf.background.url,
      seer.lineart.url,
      seer.background.url,
      getRevealCardPortrait('wolf').url,
      getRevealCardPortrait('seer').url,
      REVEAL_INK_EDGES.bloom.url,
      REVEAL_INK_EDGES.hole.url,
    ]);
  });

  it('fails fast for an id no role has', () => {
    expect(() => getRevealArt('notARole')).toThrow('[FAIL-FAST]');
  });
});
