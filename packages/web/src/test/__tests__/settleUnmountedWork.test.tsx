/**
 * The shared test teardown (`setup.ts`) settles what unmounting deferred: an open overlay's focus
 * trap returns focus in a timer that reads `document`, and that timer must run before the
 * environment that owns `document` can be torn down.
 */
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';

import { DecisionDialog } from '@/components/DecisionDialog';
import { InfoSheet } from '@/components/InfoSheet';

import { settleUnmountedWork } from '../settleUnmountedWork';

/**
 * Tracks every timer scheduled from now until the test is finished, after every `afterEach` hook
 * has run, and then requires that each one has run.
 */
function requireTimersRunByTeardown(): void {
  const ran: boolean[] = [];
  const realSetTimeout = globalThis.setTimeout;
  const tracking = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
    callback: () => void,
    ms?: number,
  ) => {
    const index = ran.push(false) - 1;
    return realSetTimeout(() => {
      ran[index] = true;
      callback();
    }, ms);
  }) as typeof setTimeout);
  onTestFinished(() => {
    tracking.mockRestore();
    expect(ran.length, 'timers the overlay scheduled from the open state on').toBeGreaterThan(0);
    expect(
      ran.filter((hasRun) => !hasRun).length,
      `timers still queued after the shared afterEach, of ${String(ran.length)} scheduled`,
    ).toBe(0);
  });
}

const OVERLAYS: ReadonlyArray<readonly [string, ReactElement]> = [
  [
    'a decision card',
    <DecisionDialog
      logName="SettleUnmountedDialog"
      key="decision"
      open
      onClose={vi.fn()}
      title="详情"
      actions={{ kind: 'auto', reason: 'Closed by the test.' }}
    >
      <button type="button">正文</button>
    </DecisionDialog>,
  ],
  [
    'a bottom sheet',
    <InfoSheet key="sheet" open title="详情" onClose={vi.fn()}>
      <button type="button">正文</button>
    </InfoSheet>,
  ],
];

describe('shared test teardown', () => {
  it.each(OVERLAYS)(
    'runs the focus return %s queues when it is unmounted',
    async (_name, overlay) => {
      render(overlay);
      const dialog = screen.getByRole('dialog', { name: '详情' });
      // The trap is active once it has moved focus into the overlay.
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
      // The overlay is still open: the shared `afterEach` unmounts it.
      requireTimersRunByTeardown();
    },
  );
});

describe('settleUnmountedWork', () => {
  it('settles while a test still has fake timers installed', async () => {
    vi.useFakeTimers();
    try {
      await settleUnmountedWork();
    } finally {
      vi.useRealTimers();
    }
  });
});
