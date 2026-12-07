/**
 * The shared test teardown settles what unmounting deferred: an open dialog's focus trap returns
 * focus in a timer that reads `document`, and that timer must run before the environment that owns
 * `document` can be torn down.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';

import { DecisionDialog } from '@/components/DecisionDialog';
import { InfoSheet } from '@/components/InfoSheet';

import { settleUnmountedWork } from '../settleUnmountedWork';

/** Runs `unmount` and returns a flag per timer it scheduled, set when that timer's callback runs. */
function recordTimersScheduledBy(unmount: () => void): boolean[] {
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
  unmount();
  tracking.mockRestore();
  return ran;
}

describe('settleUnmountedWork', () => {
  const OVERLAYS: ReadonlyArray<readonly [string, ReactElement]> = [
    [
      'a decision card',
      <DecisionDialog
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

  it.each(OVERLAYS)('runs the focus return %s queues on unmount', async (_name, overlay) => {
    render(overlay);
    const dialog = screen.getByRole('dialog', { name: '详情' });
    // The trap is active once it has moved focus into the overlay.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    const ran = recordTimersScheduledBy(cleanup);
    expect(ran.length).toBeGreaterThan(0);
    expect(ran.every(Boolean)).toBe(false);

    await settleUnmountedWork();
    expect(ran.every(Boolean)).toBe(true);
  });

  it('settles while a test still has fake timers installed', async () => {
    vi.useFakeTimers();
    try {
      await settleUnmountedWork();
    } finally {
      vi.useRealTimers();
    }
  });
});
