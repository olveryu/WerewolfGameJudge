/**
 * The app's only entry to sonner (pinned by `PACKAGE_ADAPTERS` in `eslint.config.mjs`): the one
 * toast host, rendered once by each root (the app and the admin console), and the `toast` calls
 * pages make. A toast tells the user something they can carry on past; a failure the user must act
 * on before going on stays an alert with its action key (`showAlert`, `utils/alert.ts`).
 *
 * The host draws the theme's card (`AppToaster.css`) and drops in under the screen header, so the
 * header's back key and room code stay visible. It is a child of the document body: an open modal
 * dialog hides the body's other children from assistive technology with `aria-hidden` but skips a
 * live region (`@zag-js/aria-hidden` ignores `[aria-live]`), and sonner's region is
 * `aria-live="polite"`, so a toast raised over a dialog is still announced.
 */
import './AppToaster.css';

import { createPortal } from 'react-dom';
import { toast as sonnerToast, Toaster } from 'sonner';

import { TESTIDS } from '@/testids';

/**
 * An error or a notice stays 6 s, the long end of the 4–6 s the community gives auto-dismissed
 * messages, because it carries a reason to read; sonner pauses the timer while the toast is hovered
 * or focused. Other toasts keep sonner's 4 s unless the caller passes a duration.
 */
export const REASON_TOAST_DURATION_MS = 6_000;

export interface ToastOptions {
  /** A second line under the title, e.g. why an operation failed. */
  readonly description?: string;
  /** Milliseconds on screen; `Infinity` keeps it until `toast.dismiss(id)`. */
  readonly duration?: number;
  /** A stable id: a toast with the same id replaces the visible one. */
  readonly id?: string;
}

/**
 * Toast calls: a title and optional description. `error` is something that failed; `notice` is an
 * action the app turned down by its rules with nothing broken (locked, unavailable, not yet), drawn
 * with the neutral info tone. Both stay `REASON_TOAST_DURATION_MS`. The tone is the call's name:
 * there is no colour option.
 */
export const toast = {
  success: (title: string, options?: ToastOptions): void => {
    sonnerToast.success(title, { testId: TESTIDS.toast, ...options });
  },
  info: (title: string, options?: ToastOptions): void => {
    sonnerToast.info(title, { testId: TESTIDS.toast, ...options });
  },
  warning: (title: string, options?: ToastOptions): void => {
    sonnerToast.warning(title, { testId: TESTIDS.toast, ...options });
  },
  notice: (title: string, options?: ToastOptions): void => {
    sonnerToast.info(title, {
      testId: TESTIDS.toast,
      duration: REASON_TOAST_DURATION_MS,
      ...options,
    });
  },
  error: (title: string, options?: ToastOptions): void => {
    sonnerToast.error(title, {
      testId: TESTIDS.toast,
      duration: REASON_TOAST_DURATION_MS,
      ...options,
    });
  },
  dismiss: (id: string): void => {
    sonnerToast.dismiss(id);
  },
};

const TOAST_CLASS_NAMES = {
  toast: 'app-toast',
  content: 'app-toast-content',
  title: 'app-toast-title',
  description: 'app-toast-description',
  icon: 'app-toast-icon',
  closeButton: 'app-toast-close',
};

/** The one toast host; both roots render it. */
export function AppToaster() {
  return createPortal(
    <Toaster
      className="app-toaster"
      position="top-center"
      offset={{ top: 'var(--app-toast-offset-top)' }}
      mobileOffset={{
        top: 'var(--app-toast-offset-top)',
        left: 'var(--app-toast-offset-inline)',
        right: 'var(--app-toast-offset-inline)',
      }}
      containerAriaLabel="通知"
      closeButton
      toastOptions={{ classNames: TOAST_CLASS_NAMES, closeButtonAriaLabel: '关闭通知' }}
    />,
    document.body,
  );
}
