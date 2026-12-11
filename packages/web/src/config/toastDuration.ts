/**
 * Toast durations, free of CSS and sonner imports so Node tooling (the e2e suite) reads the same
 * values as the client.
 */

/**
 * An error or a notice stays 6 s, the long end of the 4–6 s the community gives auto-dismissed
 * messages, because it carries a reason to read; sonner pauses the timer while the toast is hovered
 * or focused. Other toasts keep sonner's 4 s unless the caller passes a duration.
 */
export const REASON_TOAST_DURATION_MS = 6_000;
