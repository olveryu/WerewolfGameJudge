import { logger as sentryLogger, reactErrorHandler } from '@sentry/react';

import { recordRoomEvent } from '@/platform/diagnostics/roomEvents';
import { ApiError } from '@/platform/http/ApiError';
import { debugLogStore } from '@/utils/debugLogStore';
import { createLogger, describeValue, reactRootErrorCallbacks } from '@/utils/logger';

// The root callbacks keep Sentry's real `reactErrorHandler`, which extends a caught error's
// `cause` chain on every capture; its factory is spied to count the callbacks built on it.
vi.mock('@sentry/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sentry/react')>();
  return {
    ...actual,
    reactErrorHandler: vi.fn(actual.reactErrorHandler),
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
});

const testLog = createLogger('Test');
let consoleWarn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  // `write()` reads the build mode per call, so production forwarding is testable here.
  vi.stubEnv('PROD', true);
  debugLogStore.clear();
  vi.mocked(sentryLogger.warn).mockClear();
  consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function sentryAttributes(): unknown {
  return vi.mocked(sentryLogger.warn).mock.calls.at(-1)?.[1];
}

it('keeps the local checkpoint if the remote log sink fails', () => {
  const failure = new Error('sink unavailable');
  const report = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(sentryLogger.info).mockImplementationOnce(() => {
    throw failure;
  });
  recordRoomEvent(
    { roomCode: '1234', roomId: 'instance', gameType: 'test' },
    { type: 'room.sync.completed', revision: 8 },
  );
  expect(report).toHaveBeenCalledWith(expect.any(String), 'room.sync.completed', failure);
  expect(debugLogStore.getSnapshot().logs.at(-1)?.diagnostic).toMatchObject({ revision: 8 });
});

it('sends searchable checkpoints without serializing the supplied room or command', () => {
  const room = { roomCode: '1234', roomId: 'instance', gameType: 'test', userId: 'private' };
  const event = {
    type: 'room.command.settled',
    commandId: 'request',
    outcome: 'domainRejected',
    revision: 8,
    target: 4,
  } as const;
  recordRoomEvent(room, event);
  const expected = {
    roomCode: '1234',
    roomId: 'instance',
    gameType: 'test',
    event: 'room.command.settled',
    commandId: 'request',
    outcome: 'domainRejected',
    revision: 8,
  };
  expect(sentryLogger.info).toHaveBeenLastCalledWith('[RoomDiagnostics] room.command.settled', {
    ...expected,
    module: 'RoomDiagnostics',
  });
  expect(debugLogStore.getSnapshot().logs.at(-1)?.diagnostic).toEqual(expected);
});

describe('logger caught values', () => {
  it('sends an Error to Sentry as OpenTelemetry exception attributes next to the line attributes', () => {
    const error = new TypeError('boom');

    testLog.warn('request failed', { status: 500 }, error);

    expect(sentryLogger.warn).toHaveBeenCalledWith('[Test] request failed', {
      'exception.type': 'TypeError',
      'exception.message': 'boom',
      'exception.stacktrace': error.stack,
      module: 'Test',
      status: 500,
    });
  });

  it('describes the cause chain, so a network ApiError keeps the browser reason', () => {
    const error = new ApiError({
      kind: 'network',
      path: '/room',
      cause: new TypeError('Failed to fetch', { cause: 'socket closed' }),
    });

    testLog.warn('request failed', {}, error);

    expect(sentryAttributes()).toMatchObject({
      'exception.type': 'ApiError',
      'exception.message': 'network error for /room',
      'exception.cause': 'TypeError: Failed to fetch <- socket closed',
    });
  });

  it('ends the cause chain at five links, which also ends a chain that loops', () => {
    const error = new Error('outer');
    error.cause = error;

    testLog.warn('looped', {}, error);

    expect(sentryAttributes()).toMatchObject({
      'exception.cause': Array.from({ length: 5 }, () => 'Error: outer').join(' <- '),
    });
  });

  it("lists an AggregateError's errors", () => {
    testLog.warn('several failed', {}, new AggregateError([new Error('a'), 'b'], 'two failed'));

    expect(sentryAttributes()).toMatchObject({
      'exception.type': 'AggregateError',
      'exception.message': 'two failed',
      'exception.errors': 'Error: a\nb',
    });
  });

  it('names a DOMException, which jsdom keeps off the Error chain', () => {
    testLog.warn('play rejected', {}, new DOMException('denied', 'NotAllowedError'));

    expect(sentryAttributes()).toMatchObject({
      'exception.type': 'NotAllowedError',
      'exception.message': 'denied',
    });
  });

  it('describes a value that is not an error, with no made-up type', () => {
    const circular: { self?: unknown } = {};
    circular.self = circular;

    for (const thrown of ['offline', undefined, { code: 503 }, circular, 10n]) {
      testLog.warn('rejected', {}, thrown);
    }

    expect(
      vi
        .mocked(sentryLogger.warn)
        .mock.calls.map(([, attributes]) => attributes?.['exception.message']),
    ).toEqual(['offline', 'undefined', '{"code":503}', '[object Object]', '10']);
    expect(sentryAttributes()).toEqual({ 'exception.message': '10', module: 'Test' });
  });

  it('lets a line attribute win over an exception-derived one', () => {
    testLog.warn('rejected', { 'exception.type': 'QuotaRejection' }, new Error('full'));

    expect(sentryAttributes()).toMatchObject({
      'exception.type': 'QuotaRejection',
      'exception.message': 'full',
    });
  });

  it('keeps the logger name as `module` whatever the line attributes say', () => {
    testLog.warn('rejected', { module: 'Other' }, new Error('full'));

    expect(sentryAttributes()).toMatchObject({ module: 'Test' });
  });

  it('leaves a null or undefined attribute out instead of sending "null" or an empty string', () => {
    testLog.warn('slow', { durationMs: 900, label: undefined, reason: null });

    // `toEqual` treats an undefined property as absent, so the keys are compared.
    expect(Object.keys(vi.mocked(sentryLogger.warn).mock.calls.at(-1)?.[1] ?? {}).sort()).toEqual([
      'durationMs',
      'module',
    ]);
  });

  it('ends the cause chain at a cause that is not an error, without reading its own cause', () => {
    testLog.warn(
      'rejected',
      {},
      new Error('outer', { cause: { reason: 'x', cause: new Error('hidden') } }),
    );

    expect(sentryAttributes()).toMatchObject({
      'exception.cause': '{"reason":"x","cause":{}}',
    });
  });

  it('adds no exception attributes to a line without a caught value', () => {
    testLog.warn('slow', { durationMs: 900 });

    expect(sentryAttributes()).toEqual({ module: 'Test', durationMs: 900 });
  });

  it('hands the console the native error', () => {
    const error = new Error('boom');

    testLog.warn('request failed', { status: 500 }, error);

    expect(consoleWarn).toHaveBeenCalledWith('[Test] request failed', { status: 500 }, error);
  });

  it('leaves empty attributes out of the console and the debug panel', () => {
    const error = new Error('boom');

    testLog.warn('request failed', {}, error);

    expect(consoleWarn).toHaveBeenCalledWith('[Test] request failed', error);
    expect(debugLogStore.getSnapshot().logs.at(-1)?.message).toBe(
      '[Test] request failed Error: boom',
    );
  });

  it("writes an AggregateError's errors on the debug panel line", () => {
    testLog.warn('several failed', {}, new AggregateError([new Error('a'), 'b'], 'two failed'));

    expect(debugLogStore.getSnapshot().logs.at(-1)?.message).toBe(
      '[Test] several failed AggregateError: two failed ["Error: a","b"]',
    );
  });

  it('writes the debug panel line without the stack', () => {
    testLog.warn(
      'request failed',
      { status: 500 },
      new Error('outer', { cause: new Error('inner') }),
    );

    expect(debugLogStore.getSnapshot().logs.at(-1)?.message).toBe(
      '[Test] request failed {"status":500} Error: outer <- Error: inner',
    );
  });
});

describe('describeValue', () => {
  it('writes a string as itself and any other value as text', () => {
    expect([undefined, 'gone', 3, { ok: true }, [1, 'a']].map(describeValue)).toEqual([
      'undefined',
      'gone',
      '3',
      '{"ok":true}',
      '[1,"a"]',
    ]);
  });
});

describe('logger signature', () => {
  // `tsc --noEmit` checks this file: each directive fails the typecheck once its line compiles.
  it('takes a caught value only as the third argument', () => {
    const caught: unknown = new Error('boom');

    // @ts-expect-error An Error is not an attribute value.
    testLog.warn('m', { error: new Error('boom') });
    // @ts-expect-error A DOMException is not an attribute value.
    testLog.warn('m', { error: new DOMException('boom') });
    // @ts-expect-error An unknown is not an attribute value.
    testLog.warn('m', { error: caught });
    // @ts-expect-error The caught value is not the attributes argument.
    testLog.warn('m', new Error('boom'));
    // @ts-expect-error A line takes at most one caught value.
    testLog.warn('m', {}, caught, 'extra');
    expect(vi.mocked(sentryLogger.warn)).toHaveBeenCalledTimes(5);
  });

  it('takes only the attribute values Sentry stores as typed attributes', () => {
    // @ts-expect-error A nested object is stored as JSON text, or as a value-with-unit.
    testLog.warn('m', { nested: { value: 1 } });
    // @ts-expect-error An array of objects is not a typed attribute.
    testLog.warn('m', { list: [{ id: 1 }] });
    // @ts-expect-error An array mixing value types is not a typed attribute.
    testLog.warn('m', { list: [1, 'a'] });
    testLog.warn('m', { ids: ['a', 'b'], counts: [1, 2], flags: [true] });

    expect(sentryAttributes()).toEqual({
      module: 'Test',
      ids: ['a', 'b'],
      counts: [1, 2],
      flags: [true],
    });
  });
});

describe('reactRootErrorCallbacks', () => {
  const callbacks = [
    ['onUncaughtError', reactRootErrorCallbacks.onUncaughtError],
    ['onCaughtError', reactRootErrorCallbacks.onCaughtError],
    ['onRecoverableError', reactRootErrorCallbacks.onRecoverableError],
  ] as const;
  const errorInfo = { componentStack: '\n    at SceneCanvas' };

  function webglFailure(): Error {
    return new Error('No WebGL context could be created', {
      cause: new Error('WebGL2 is disabled'),
    });
  }

  /** The live `cause` chain's link names, outermost first. */
  function liveCauseNames(error: Error): readonly string[] {
    const names: string[] = [];
    let cause: unknown = error.cause;
    while (cause instanceof Error) {
      names.push(cause.name);
      cause = cause.cause;
    }
    return names;
  }

  function lastPanelLine(): string | undefined {
    return debugLogStore.getSnapshot().logs.at(-1)?.message;
  }

  it('builds each of the three root callbacks on a Sentry reactErrorHandler', () => {
    // Created at module load, once per callback.
    expect(vi.mocked(reactErrorHandler)).toHaveBeenCalledTimes(3);
  });

  it.each(callbacks)(
    '%s: the logger writes the error as thrown, not as Sentry extended it',
    (_, callback) => {
      const error = webglFailure();

      callback(error, errorInfo);
      testLog.warn('scene layer failed', { part: 'canvas' }, error);

      expect(liveCauseNames(error)).toEqual(['Error', 'React ErrorBoundary Error']);
      expect(sentryAttributes()).toEqual({
        'exception.type': 'Error',
        'exception.message': 'No WebGL context could be created',
        'exception.stacktrace': error.stack,
        'exception.cause': 'Error: WebGL2 is disabled',
        part: 'canvas',
        module: 'Test',
      });
      expect(lastPanelLine()).toBe(
        '[Test] scene layer failed {"part":"canvas"} Error: No WebGL context could be created <- Error: WebGL2 is disabled',
      );
    },
  );

  it('writes a recorded error exactly as it wrote the same error before any capture', () => {
    const error = webglFailure();
    testLog.warn('scene layer failed', {}, error);
    const beforeCapture = { attributes: sentryAttributes(), panel: lastPanelLine() };

    reactRootErrorCallbacks.onCaughtError(error, errorInfo);
    testLog.warn('scene layer failed', {}, error);

    expect({ attributes: sentryAttributes(), panel: lastPanelLine() }).toEqual(beforeCapture);
  });

  it('keeps the first record when the same value is caught again', () => {
    const error = webglFailure();

    reactRootErrorCallbacks.onCaughtError(error, errorInfo);
    reactRootErrorCallbacks.onCaughtError(error, { componentStack: '\n    at SeatDecoration' });
    testLog.warn('scene layer failed', {}, error);
    const first = sentryAttributes();
    reactRootErrorCallbacks.onCaughtError(error, errorInfo);
    testLog.warn('scene layer failed', {}, error);

    expect(liveCauseNames(error)).toEqual([
      'Error',
      'React ErrorBoundary Error',
      'React ErrorBoundary Error',
      'React ErrorBoundary Error',
    ]);
    expect(first).toMatchObject({ 'exception.cause': 'Error: WebGL2 is disabled' });
    expect(sentryAttributes()).toEqual(first);
  });

  it('writes a thrown primitive by its description', () => {
    reactRootErrorCallbacks.onCaughtError('offline', errorInfo);
    testLog.warn('scene layer failed', {}, 'offline');

    expect(sentryAttributes()).toEqual({ 'exception.message': 'offline', module: 'Test' });
  });
});
