/**
 * Global alert queue for the app's single alert dialog (`AlertHost`).
 *
 * An external store: `showAlert` publishes the current alert and `AlertHost` renders it through
 * `useSyncExternalStore`. Every call bumps a generation so a button callback can tell whether its
 * alert was replaced while it ran.
 */

import type { DialogKey, DialogKeysChoice } from '@/components/DialogKeys';

/** 「知道了」: acknowledges an informational alert. */
export const ACKNOWLEDGE_KEYS: DialogKeysChoice = {
  kind: 'confirm',
  confirm: { label: '知道了', onPress: () => undefined },
};
/** 「取消」: closes the alert without acting. */
export const CANCEL_KEY: DialogKey = { label: '取消', onPress: () => undefined };

/**
 * What the alert asks: its keys (`DialogKeys`; every key closes the alert once its press settles),
 * or a prompt, whose 取消 / 确定 keys the host draws around a text input.
 */
export type AlertBody =
  | { readonly kind: 'keys'; readonly keys: DialogKeysChoice }
  | {
      readonly kind: 'prompt';
      readonly placeholder?: string;
      readonly defaultValue: string;
      readonly onConfirm: (value: string) => void | Promise<unknown>;
    };

export interface AlertConfig {
  /** Identity of this alert; a replacement alert carries a new generation. */
  readonly generation: number;
  readonly title: string;
  readonly message?: string;
  readonly body: AlertBody;
}

let current: AlertConfig | null = null;
let generation = 0;
/** While blocked (the "继续游戏" overlay), new alerts are dropped and the visible one closes. */
let blocked = false;
const listeners = new Set<() => void>();

function publish(next: AlertConfig | null): void {
  current = next;
  for (const listener of listeners) listener();
}

/** Store contract for `useSyncExternalStore`. */
export const alertStore = {
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: (): AlertConfig | null => current,
};

/** Blocks or unblocks alerts; blocking also closes the visible alert. */
export function setAlertBlocked(isBlocked: boolean): void {
  blocked = isBlocked;
  if (isBlocked) publish(null);
}

/** Closes the alert with `expectedGeneration` unless a newer alert has replaced it. */
export function dismissAlert(expectedGeneration: number): void {
  if (expectedGeneration !== generation) return;
  generation += 1;
  publish(null);
}

/** The default keys: a single 确定. */
const OK_KEYS: DialogKeysChoice = {
  kind: 'confirm',
  confirm: { label: '确定', onPress: () => undefined },
};

/** Shows an alert; defaults to a single 确定 key. Dropped while alerts are blocked. */
export function showAlert(title: string, message?: string, keys?: DialogKeysChoice): void {
  showAlertWithGeneration(title, message, keys);
}

/** Shows an alert and returns its identity for state-scoped dismissal. */
export function showAlertWithGeneration(
  title: string,
  message?: string,
  keys: DialogKeysChoice = OK_KEYS,
): number | null {
  if (blocked) return null;
  generation += 1;
  publish({ generation, title, message, body: { kind: 'keys', keys } });
  return generation;
}

/** Shows a prompt with a text input; `onConfirm` receives the trimmed value. */
export function showPrompt(
  title: string,
  options: {
    placeholder?: string;
    defaultValue?: string;
    /** A promise keeps 确定 busy and the prompt open until it settles (DialogKeys). */
    onConfirm: (value: string) => void | Promise<unknown>;
  },
): void {
  const { placeholder, defaultValue = '', onConfirm } = options;
  if (blocked) return;
  generation += 1;
  publish({ generation, title, body: { kind: 'prompt', placeholder, defaultValue, onConfirm } });
}
