import { Component, type ReactNode, Suspense, use } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cacheLoad } from '@/utils/cacheLoad';

class CapturingBoundary extends Component<{ readonly children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? <p>failed</p> : this.props.children;
  }
}

const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

describe('cacheLoad', () => {
  let previousActEnvironment: boolean | undefined;

  beforeEach(() => {
    previousActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
  });

  afterEach(() => {
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  });

  it('returns the same promise and loads once while the load is pending or fulfilled', async () => {
    const load = vi.fn(() => Promise.resolve('module'));
    const cached = cacheLoad(load);

    const first = cached();
    expect(cached()).toBe(first);
    await expect(first).resolves.toBe('module');
    expect(cached()).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps a rejected load: later calls return the same rejection without loading again', async () => {
    vi.useFakeTimers();
    try {
      const failure = new Error('init failed');
      const load = vi.fn<() => Promise<string>>().mockRejectedValue(failure);
      const cached = cacheLoad(load);

      const failed = cached();
      await expect(failed).rejects.toBe(failure);
      expect(cached()).toBe(failed);
      // Still the same rejection once every pending timer has run: the failure is never dropped later.
      await vi.runAllTimersAsync();
      expect(cached()).toBe(failed);
      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('delivers a failure read with use() to the error boundary after one load', async () => {
    // A real root without act(): act() batches the Suspense retries a browser would run.
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    const load = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      throw new Error('init failed');
    });
    const cached = cacheLoad(load);
    function Reader() {
      return <p>{use(cached())}</p>;
    }
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host, { onCaughtError: () => {} });

    try {
      root.render(
        <CapturingBoundary>
          <Suspense fallback={<p>loading</p>}>
            <Reader />
          </Suspense>
        </CapturingBoundary>,
      );
      await vi.waitFor(() => expect(host.textContent).toBe('failed'), { timeout: 1000 });

      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      root.unmount();
      host.remove();
    }
  });
});
