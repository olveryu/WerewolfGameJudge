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

  it('reports a cause that JSON cannot represent instead of throwing', () => {
    const circular: { self?: unknown } = {};
    circular.self = circular;
    expect(errorReport(new Error('outer', { cause: circular })).errorCause).toBe('[object Object]');
    expect(errorReport(new Error('outer', { cause: 10n })).errorCause).toBe('[object BigInt]');
    expect(errorReport(new Error('outer', { cause: Symbol('lost') })).errorCause).toBe(
      'Symbol(lost)',
    );
    function teardown() {}
    // A function is written by its source text, whose spacing depends on the build.
    expect(errorReport(new Error('outer', { cause: teardown })).errorCause).toMatch(
      /^function teardown\(\)/,
    );
  });

  it('ends a cause chain that loops back with a cycle marker', () => {
    const first = new Error('first');
    const second = new Error('second', { cause: first });
    first.cause = second;
    expect(errorReport(first).errorCause).toBe('Error: second <- [cycle]');
  });

  it('reports a thrown value without a prototype', () => {
    const bare = Object.assign(Object.create(null) as object, { code: 7 });
    expect(errorReport(bare)).toEqual({ errorMessage: '{"code":7}' });
    const bareCircular = Object.create(null) as { self?: unknown };
    bareCircular.self = bareCircular;
    expect(errorReport(bareCircular)).toEqual({ errorMessage: '[object Object]' });
  });

  it('omits the cause when there is none and stringifies a thrown non-error', () => {
    expect(errorReport(new Error('plain'))).not.toHaveProperty('errorCause');
    expect(errorReport('boom')).toEqual({ errorMessage: 'boom' });
  });
});
