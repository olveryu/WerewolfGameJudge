/**
 * Global alert queue for the app's single alert dialog (`AlertHost`).
 *
 * An external store: `showAlert` publishes the current alert and `AlertHost` renders it through
 * `useSyncExternalStore`. Every call bumps a generation, so a caller can tell whether the alert it
 * showed is still the current one (`onShown`) and the host closes only the alert a key answered.
 */

import type { ReactNode } from 'react';

import type { ActionDrawing } from '@/components/ActionArt';
import type { DialogKey } from '@/components/DialogKeys';
import type { ReadingFacts } from '@/components/ReadingRows';

/**
 * A queued alert's key only answers: its press is synchronous and the alert closes at once. Work
 * a confirmation asks about runs on the submit key that asked (its `ask`, keyPress.ts), which
 * shows it busy and presents its failure; an alert key never holds a request of its own.
 */
export type AlertKey = Extract<DialogKey, { readonly onPress: () => void }>;

/** A queued alert's keys: at most one filled key and one way out (as `DialogKeysChoice`). */
export type AlertKeys =
  | {
      readonly kind: 'confirm';
      readonly confirm: AlertKey;
      readonly dismiss?: AlertKey;
      readonly danger?: boolean;
    }
  | {
      readonly kind: 'dismiss';
      readonly dismiss: AlertKey;
      readonly confirm?: never;
      readonly danger?: never;
    };

/** 「知道了」: acknowledges an informational alert. */
export const ACKNOWLEDGE_KEYS: AlertKeys = {
  kind: 'confirm',
  confirm: { label: '知道了', onPress: () => undefined },
};
/** 「取消」: closes the alert without acting. */
export const CANCEL_KEY: AlertKey = { label: '取消', onPress: () => undefined };

/**
 * What the alert asks: its keys (`DialogKeys`; every key closes the alert when pressed),
 * or a prompt, whose 取消 / 确定 keys the host draws around a text input.
 */
export type AlertBody =
  | { readonly kind: 'keys'; readonly keys: AlertKeys }
  | {
      readonly kind: 'prompt';
      readonly placeholder?: string;
      readonly defaultValue: string;
      readonly onConfirm: (value: string) => void;
    };

export interface AlertConfig {
  readonly detail?: ReactNode;
  readonly drawing?: ActionDrawing;
  /** Identity of this alert; a replacement alert carries a new generation. */
  readonly generation: number;
  readonly title: string;
  readonly message?: string;
  readonly facts?: ReadingFacts;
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
const OK_KEYS: AlertKeys = {
  kind: 'confirm',
  confirm: { label: '确定', onPress: () => undefined },
};

/** Shows an alert; defaults to a single 确定 key. Dropped while alerts are blocked. */
export function showAlert(
  title: string,
  message?: string,
  keys?: AlertKeys,
  facts?: ReadingFacts,
): void {
  showAlertWithGeneration(title, message, keys, facts);
}

/** Shows an alert and returns its identity for state-scoped dismissal. */
export function showAlertWithGeneration(
  title: string,
  message?: string,
  keys: AlertKeys = OK_KEYS,
  facts?: ReadingFacts,
  drawing?: ActionDrawing,
  detail?: ReactNode,
): number | null {
  if (blocked) return null;
  generation += 1;
  publish({
    generation,
    title,
    message,
    facts,
    drawing,
    detail,
    body: { kind: 'keys', keys },
  });
  return generation;
}

/** Shows a prompt with a text input; `onConfirm` receives the trimmed value. */
export function showPrompt(
  title: string,
  options: { placeholder?: string; defaultValue?: string; onConfirm: (value: string) => void },
): void {
  const { placeholder, defaultValue = '', onConfirm } = options;
  if (blocked) return;
  generation += 1;
  publish({ generation, title, body: { kind: 'prompt', placeholder, defaultValue, onConfirm } });
}
