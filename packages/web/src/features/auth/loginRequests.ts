/**
 * Login requests for the app's single `LoginDialog`. Callers await `requestLogin`; the dialog
 * resolves it with how the request ended.
 */

/** Where the dialog opens and how the email form behaves. */
export interface LoginRequest {
  title: string;
  subtitle?: string;
  /** Instruction that applies to the method picker only. */
  optionsSubtitle?: string;
  /** Opens straight into the email form instead of the method list. */
  startWith?: 'options' | 'emailSignIn' | 'emailSignUp';
  /** The caller's task, independent of the email endpoint and the session's current user. */
  intent?: 'bind' | 'register' | 'switch' | 'expired';
  /** Sign the current account out before email sign-in (switch account). */
  signOutFirst?: boolean;
  /**
   * Toast 登录成功 after a sign-in by any method. Set it only where the sign-in carries on no action
   * of the user's and nothing else shows it (switch account, session expiry outside a RequireUser
   * page); a sign-in that carries on the caller's action leaves it unset and stays silent. Sign-up
   * toasts its own 绑定成功/注册成功 regardless.
   */
  showSuccessOnLogin?: boolean;
  hideDisplayName?: boolean;
  /** Offer the sign-in ↔ sign-up toggle (default true). */
  showToggleMode?: boolean;
  /**
   * Offer 匿名登录 in the method list (default true). Set false where an anonymous account cannot do
   * what the request is for (opening packs needs a bound account), so signing in anonymously would
   * close the dialog and leave the user where they started.
   */
  offerAnonymous?: boolean;
}

export type LoginOutcome = 'signedIn' | 'signedUp' | 'cancelled';

export interface PendingLogin {
  /** This request's identity: a newer request, even one with the same `request`, has a new id. */
  readonly id: number;
  readonly request: LoginRequest;
  /**
   * Ends this request with `outcome` and closes its dialog. A request ends once: after it was
   * superseded or withdrawn, a late settle (an in-flight sign-in finishing) changes nothing.
   */
  readonly settle: (outcome: LoginOutcome) => void;
}

let pending: PendingLogin | null = null;
let lastId = 0;
const listeners = new Set<() => void>();

function publish(next: PendingLogin | null): void {
  pending = next;
  for (const listener of listeners) listener();
}

/** Store contract for `useSyncExternalStore`. */
export const loginRequestStore = {
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: (): PendingLogin | null => pending,
};

/**
 * Opens the login dialog; a request already open is cancelled first. Aborting `signal` withdraws
 * this request: its dialog closes and it resolves `cancelled`.
 */
export function requestLogin(request: LoginRequest, signal?: AbortSignal): Promise<LoginOutcome> {
  pending?.settle('cancelled');
  return new Promise((resolve) => {
    lastId += 1;
    const entry: PendingLogin = {
      id: lastId,
      request,
      settle: (outcome) => {
        if (pending !== entry) return;
        publish(null);
        resolve(outcome);
      },
    };
    signal?.addEventListener('abort', () => entry.settle('cancelled'), { once: true });
    publish(entry);
  });
}
