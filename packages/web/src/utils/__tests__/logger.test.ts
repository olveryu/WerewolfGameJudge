import { reactErrorHandler } from '@sentry/react';

import { errorAttributes, reactRootErrorCallbacks, thrownErrorAttributes } from '@/utils/logger';

vi.mock('@sentry/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sentry/react')>();
  return { ...actual, reactErrorHandler: vi.fn(actual.reactErrorHandler) };
});

describe('errorAttributes', () => {
  it('keeps an Error queryable by name, message, and stack', () => {
    const error = new TypeError('boom');

    expect(errorAttributes(error)).toEqual({
      errorName: 'TypeError',
      errorMessage: 'boom',
      errorStack: error.stack,
    });
  });

  it('keeps a thrown non-Error as its string form', () => {
    expect(errorAttributes('offline')).toEqual({ errorMessage: 'offline' });
  });
});

/**
 * What `HTMLImageElement.decode()` rejects with: a DOMException named `EncodingError`. Browsers
 * make DOMException an Error subclass; jsdom does not, so the test builds a named Error instead.
 */
function decodeFailure(): Error {
  return Object.assign(new Error('The source image cannot be decoded.'), { name: 'EncodingError' });
}

describe('errorAttributes cause chain', () => {
  it('flattens the name, message, stack and the whole cause chain', () => {
    const root = decodeFailure();
    const middle = new TypeError('Image load failed', { cause: root });
    const error = new Error('Scene bitmap /a.webp failed to decode after 3 attempts', {
      cause: middle,
    });

    expect(errorAttributes(error)).toEqual({
      errorName: 'Error',
      errorMessage: 'Scene bitmap /a.webp failed to decode after 3 attempts',
      errorStack: error.stack,
      errorCause:
        'TypeError: Image load failed <- EncodingError: The source image cannot be decoded.',
    });
  });

  it('ends the chain at a cause that is not an Error', () => {
    const error = new Error('outer', { cause: 'socket closed' });
    expect(errorAttributes(error).errorCause).toBe('socket closed');
    const coded = new Error('outer', { cause: { code: 503 } });
    expect(errorAttributes(coded).errorCause).toBe('{"code":503}');
  });

  it('reports a cause that JSON cannot represent instead of throwing', () => {
    const circular: { self?: unknown } = {};
    circular.self = circular;
    expect(errorAttributes(new Error('outer', { cause: circular })).errorCause).toBe(
      '[object Object]',
    );
    expect(errorAttributes(new Error('outer', { cause: 10n })).errorCause).toBe('[object BigInt]');
    expect(errorAttributes(new Error('outer', { cause: Symbol('lost') })).errorCause).toBe(
      'Symbol(lost)',
    );
    function teardown() {}
    // A function is written by its source text, whose spacing depends on the build.
    expect(errorAttributes(new Error('outer', { cause: teardown })).errorCause).toMatch(
      /^function teardown\(\)/,
    );
  });

  it('ends a cause chain that loops back with a cycle marker', () => {
    const first = new Error('first');
    const second = new Error('second', { cause: first });
    first.cause = second;
    expect(errorAttributes(first).errorCause).toBe('Error: second <- [cycle]');
  });

  it('reports a thrown value without a prototype', () => {
    const bare = Object.assign(Object.create(null) as object, { code: 7 });
    expect(errorAttributes(bare)).toEqual({ errorMessage: '{"code":7}' });
    const bareCircular = Object.create(null) as { self?: unknown };
    bareCircular.self = bareCircular;
    expect(errorAttributes(bareCircular)).toEqual({ errorMessage: '[object Object]' });
  });

  it('omits the cause when there is none and stringifies a thrown non-error', () => {
    expect(errorAttributes(new Error('plain'))).not.toHaveProperty('errorCause');
    expect(errorAttributes('boom')).toEqual({ errorMessage: 'boom' });
  });
});

describe('reactRootErrorCallbacks', () => {
  const callbacks = [
    ['onUncaughtError', reactRootErrorCallbacks.onUncaughtError],
    ['onCaughtError', reactRootErrorCallbacks.onCaughtError],
    ['onRecoverableError', reactRootErrorCallbacks.onRecoverableError],
  ] as const;

  it('wraps a Sentry reactErrorHandler for each of the three root callbacks', () => {
    // Created at module load, once per callback.
    expect(vi.mocked(reactErrorHandler)).toHaveBeenCalledTimes(3);
  });

  it.each(callbacks)('%s records the error as thrown before Sentry extends it', (_, callback) => {
    const error = new Error('No WebGL context could be created', {
      cause: new Error('WebGL2 is disabled'),
    });
    callback(error, { componentStack: '\n    at SceneCanvas' });
    // Sentry appended its synthetic ErrorBoundary error to the cause chain.
    expect(errorAttributes(error).errorCause).toContain('React ErrorBoundary');
    expect(thrownErrorAttributes(error).errorCause).toBe('Error: WebGL2 is disabled');
  });

  it('keeps the first record when the same value is caught again', () => {
    const error = new Error('No WebGL context could be created', {
      cause: new Error('WebGL2 is disabled'),
    });
    reactRootErrorCallbacks.onCaughtError(error, { componentStack: '\n    at SceneCanvas' });
    reactRootErrorCallbacks.onCaughtError(error, { componentStack: '\n    at SeatDecoration' });
    expect(thrownErrorAttributes(error).errorCause).toBe('Error: WebGL2 is disabled');
  });

  it('describes a value no root callback recorded as it is now, a primitive included', () => {
    const error = new Error('boom', { cause: new Error('root cause') });
    expect(thrownErrorAttributes(error)).toEqual(errorAttributes(error));
    expect(thrownErrorAttributes('offline')).toEqual({ errorMessage: 'offline' });
  });
});
