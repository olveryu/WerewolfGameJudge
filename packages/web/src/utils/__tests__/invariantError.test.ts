/** A broken invariant files one Sentry issue with its context, whichever path reports it first. */
import * as Sentry from '@sentry/react';

import { handleError } from '@/utils/errorPipeline';
import { InvariantError, invariantEventForSentry } from '@/utils/invariantError';

vi.mock('@/utils/alert', () => ({ showAlert: vi.fn() }));
vi.mock('@/utils/alertPresets', () => ({ showErrorToast: vi.fn(), showActionAlert: vi.fn() }));

const CONTEXT = {
  game: 'avalon',
  phase: 'ended',
  step: null,
  rule: 'zone-key-duplicate',
  keys: ['restart', 'restart'],
};

/** A Sentry error event, typed as `beforeSend` receives it. */
function errorEvent(fields: Omit<Sentry.ErrorEvent, 'type'> = {}): Sentry.ErrorEvent {
  return { type: undefined, ...fields };
}

describe('invariantEventForSentry', () => {
  it('adds the invariant context, the game tag and a class-and-message fingerprint', () => {
    const error = new InvariantError('Zone declares a key twice', CONTEXT);
    const event = invariantEventForSentry(
      errorEvent({ tags: { handler: '进入房间' }, fingerprint: ['进入房间', 'x'] }),
      { originalException: error },
    );
    expect(event.contexts?.invariant).toEqual(CONTEXT);
    expect(event.tags).toEqual({ handler: '进入房间', game: 'avalon' });
    expect(event.fingerprint).toEqual(['InvariantError', 'Zone declares a key twice']);
  });

  it('leaves the game tag off when the context names no game', () => {
    const error = new InvariantError('Broken', { rule: 'r' });
    const event = invariantEventForSentry(errorEvent(), { originalException: error });
    expect(event.tags).toBeUndefined();
    expect(event.contexts?.invariant).toEqual({ rule: 'r' });
  });

  it('passes any other error through untouched', () => {
    const event = errorEvent({ tags: { handler: 'h' } });
    expect(invariantEventForSentry(event, { originalException: new Error('boom') })).toBe(event);
  });
});

describe('an invariant thrown in render', () => {
  const sent: Sentry.ErrorEvent[] = [];

  beforeAll(() => {
    Sentry.init({
      dsn: 'https://public@o0.ingest.sentry.io/0',
      integrations: [],
      // The production hook, recorded; returning null keeps the event off the network.
      beforeSend: (event, hint) => {
        sent.push(invariantEventForSentry(event, hint));
        return null;
      },
    });
  });

  afterAll(() => Sentry.close());

  it("keeps the context when React's handler reports before the route error element", async () => {
    const error = new InvariantError('Zone declares a key twice', CONTEXT);
    const logger = { warn: vi.fn(), error: vi.fn() };

    // The order React 19 runs them: `onCaughtError` in commit, the error element's effect later.
    Sentry.reactErrorHandler()(error, { componentStack: '\n    at RoomActionZone' });
    handleError(error, { label: '进入房间', logger, feedback: false });
    await Sentry.flush(2000);

    expect(sent).toHaveLength(1);
    const [event] = sent;
    expect(event?.tags?.game).toBe('avalon');
    expect(event?.contexts?.invariant).toEqual(CONTEXT);
    expect(event?.fingerprint).toEqual(['InvariantError', 'Zone declares a key twice']);
    // The second report is dropped as already captured; its log line still carries the context.
    expect(logger.error).toHaveBeenCalledWith('[进入房间] unexpected error', CONTEXT, error);
  });
});
