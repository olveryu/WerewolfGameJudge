import { describe, expect, it } from 'vitest';

import { isCaughtError } from '@/utils/caughtError';

describe('isCaughtError', () => {
  it('accepts an Error and a DOMException from the jsdom realm', () => {
    const domException = new DOMException('play() was interrupted', 'AbortError');
    // The jsdom realm's DOMException is not on the Node realm's Error chain.
    expect(domException instanceof Error).toBe(false);
    expect(isCaughtError(domException)).toBe(true);
    expect(isCaughtError(new TypeError('Failed to fetch'))).toBe(true);
  });

  it('rejects values that only look like errors', () => {
    expect(isCaughtError({ name: 'AbortError', message: 'aborted' })).toBe(false);
    expect(isCaughtError('AbortError')).toBe(false);
    expect(isCaughtError(undefined)).toBe(false);
  });
});
