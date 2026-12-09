import { describe, expect, it } from 'vitest';

import { errorReport } from '@/scene/errorReport';

/**
 * What `HTMLImageElement.decode()` rejects with: a DOMException named `EncodingError`. Browsers
 * make DOMException an Error subclass; jsdom does not, so the test builds a named Error instead.
 */
function decodeFailure(): Error {
  return Object.assign(new Error('The source image cannot be decoded.'), { name: 'EncodingError' });
}

describe('errorReport', () => {
  it('flattens the name, message, stack and the whole cause chain', () => {
    const root = decodeFailure();
    const middle = new TypeError('Image load failed', { cause: root });
    const error = new Error('Scene bitmap /a.webp failed to decode after 3 attempts', {
      cause: middle,
    });

    expect(errorReport(error)).toEqual({
      errorName: 'Error',
      errorMessage: 'Scene bitmap /a.webp failed to decode after 3 attempts',
      errorStack: error.stack,
      errorCause:
        'TypeError: Image load failed <- EncodingError: The source image cannot be decoded.',
    });
  });

  it('ends the chain at a cause that is not an Error', () => {
    const error = new Error('outer', { cause: 'socket closed' });
    expect(errorReport(error).errorCause).toBe('socket closed');
    const coded = new Error('outer', { cause: { code: 503 } });
    expect(errorReport(coded).errorCause).toBe('{"code":503}');
  });

  it('omits the cause when there is none and stringifies a thrown non-error', () => {
    expect(errorReport(new Error('plain'))).not.toHaveProperty('errorCause');
    expect(errorReport('boom')).toEqual({ errorMessage: 'boom' });
  });
});
