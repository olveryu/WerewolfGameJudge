import { getRevealArt, getRevealCardPortrait } from '../revealArt';

describe('fibking reveal art', () => {
  it('fails fast for an id no role has', () => {
    expect(() => getRevealArt('notARole')).toThrow('[FAIL-FAST]');
    expect(() => getRevealCardPortrait('notARole')).toThrow('[FAIL-FAST]');
  });
});
