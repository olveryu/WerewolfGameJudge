/**
 * Unmounting can leave deferred work behind: an open Ark dialog's focus trap returns focus in a
 * zero-delay timer scheduled by its effect cleanup (`@zag-js/focus-trap` `deactivate`), and the
 * callback reads `document`. Vitest deletes the jsdom globals when a test file's environment is
 * torn down, so a timer still queued at that point throws `ReferenceError: document is not
 * defined` outside any test and fails the run with every test green.
 *
 * Awaiting one zero-delay macrotask after `cleanup()` runs that work while the DOM still exists,
 * inside the test that produced it: Node runs timers of the same duration in the order they were
 * scheduled, so this timer fires after every zero-delay timer the unmount queued synchronously.
 * Work the unmount defers further (a timer scheduled from a promise or from another timer) is not
 * covered; the teardown test in `__tests__/settleUnmountedWork.test.tsx` fails if an overlay's
 * unmount starts doing that. It uses the timer captured when this module loads, so a test that
 * left fake timers installed cannot stall it; work queued on fake timers never fires after
 * teardown in the first place.
 */
const realSetTimeout = globalThis.setTimeout;

export function settleUnmountedWork(): Promise<void> {
  return new Promise((resolve) => {
    realSetTimeout(resolve, 0);
  });
}
