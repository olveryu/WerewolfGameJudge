/**
 * Waits for every rendered Ark tabs trigger to start. Ark tabs start their state machine a
 * microtask after mount (zag's useMachine), which re-renders the root and drops `data-ssr` from
 * each trigger. Waiting here runs that start inside RTL's waitFor, which turns the act environment
 * off while it polls and then drains pending microtasks, so React does not warn about an update
 * outside act. If the tabs never start, the wait times out and the test fails.
 */
import { screen, waitFor } from '@testing-library/react';
import { expect } from 'vitest';

export async function waitForTabsStarted(): Promise<void> {
  await waitFor(() => {
    for (const trigger of screen.getAllByRole('tab'))
      expect(trigger).not.toHaveAttribute('data-ssr');
  });
}
