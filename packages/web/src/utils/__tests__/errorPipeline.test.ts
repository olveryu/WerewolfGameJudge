import * as Sentry from '@sentry/react';

import { NETWORK_ERROR } from '@/config/errorMessages';
import { showAlert } from '@/utils/alert';
import { showActionAlert, showErrorToast } from '@/utils/alertPresets';
import { handleError } from '@/utils/errorPipeline';
import { InvariantError } from '@/utils/invariantError';

const sentry = vi.hoisted(() => ({
  scope: { setTag: vi.fn(), setContext: vi.fn(), setFingerprint: vi.fn() },
  isScopeRun: { current: false },
}));
// The scope callback runs only where a test asks for it (the invariant context case).
vi.mock('@sentry/react', () => ({
  withScope: vi.fn((callback: (scope: typeof sentry.scope) => void) => {
    if (sentry.isScopeRun.current) callback(sentry.scope);
  }),
  captureException: vi.fn(),
}));
vi.mock('@/utils/alert', () => ({ showAlert: vi.fn() }));
vi.mock('@/utils/alertPresets', () => ({ showErrorToast: vi.fn(), showActionAlert: vi.fn() }));

const logger = { warn: vi.fn(), error: vi.fn() };

describe('handleError feedback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('defaults to an error toast titled by the label, the message under it', () => {
    handleError(new Error('boom'), { label: '保存设置', logger, alertMessage: '请重试' });
    expect(showErrorToast).toHaveBeenCalledWith('保存设置失败', '请重试');
    expect(showAlert).not.toHaveBeenCalled();
  });

  it('gives a network failure the network message in the same outlet', () => {
    handleError(new TypeError('Failed to fetch'), { label: '保存设置', logger });
    expect(showErrorToast).toHaveBeenCalledWith('保存设置失败', NETWORK_ERROR);
  });

  it('keeps a network failure a toast even where a failure would get an action key', () => {
    const action = { text: '重新进入', onPress: vi.fn() };
    handleError(new TypeError('Failed to fetch'), { label: '入座', logger, feedback: action });
    expect(showErrorToast).toHaveBeenCalledWith('入座失败', NETWORK_ERROR);
    expect(showActionAlert).not.toHaveBeenCalled();
  });

  it('shows an alert only when asked, with the action key when one is given', () => {
    const action = { text: '重新进入', onPress: vi.fn() };
    handleError(new Error('boom'), { label: '加入房间', logger, feedback: 'alert' });
    handleError(new Error('boom'), { label: '离座', logger, feedback: action, alertMessage: 'm' });
    handleError(new Error('boom'), { label: '后台', logger, feedback: false });
    expect(showAlert).toHaveBeenCalledWith('加入房间失败', 'boom');
    expect(showActionAlert).toHaveBeenCalledWith('离座失败', 'm', action);
    expect(showErrorToast).not.toHaveBeenCalled();
  });
});

describe('handleError invariant context', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    sentry.isScopeRun.current = false;
  });

  it('logs an InvariantError with its context as Structured Logs attributes, then reports it', () => {
    sentry.isScopeRun.current = true;
    const { scope } = sentry;
    const context = { game: 'avalon', phase: 'ended', step: null, rule: 'r', keys: ['a', 'a'] };
    const error = new InvariantError('Zone repeats a key', context);

    handleError(error, { label: '进入房间', logger, feedback: false });

    expect(logger.error).toHaveBeenCalledWith('[进入房间] unexpected error', error, context);
    // The event's invariant fields come from `beforeSend` (invariantError.test.ts), not this scope.
    expect(scope.setContext).not.toHaveBeenCalled();
    expect(scope.setTag).toHaveBeenCalledWith('handler', '进入房间');
    expect(scope.setTag).not.toHaveBeenCalledWith('game', expect.anything());
    expect(Sentry.captureException).toHaveBeenCalledWith(error);
  });
});
