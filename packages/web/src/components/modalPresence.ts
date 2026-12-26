/**
 * Which modal dialogs are open: the one registry, written only by `AppDialog.Root` and
 * `AppDrawer.Root` (`AppDialog.tsx`), the app's only entry to Ark's dialog and drawer. The toast
 * host reads it to hold an arrival notice while a modal is open (`AppToaster.tsx`), and the
 * 猜猜我是谁 stage to keep its turn keys from answering the press that closes one (`ForeheadStage`).
 */
import { log } from '@/utils/logger';

const presenceLog = log.extend('ModalPresence');

/** Each open registration's name, for debug logs. */
const open = new Map<symbol, string>();
const listeners = new Set<() => void>();

/**
 * An immutable snapshot, replaced on every registration and unregistration. `version` counts the
 * changes: open → closed → open ends on the same `open` with a new `version`.
 */
export interface ModalPresence {
  readonly version: number;
  readonly open: boolean;
}

let snapshot: ModalPresence = { version: 0, open: false };

function publish(): void {
  snapshot = { version: snapshot.version + 1, open: open.size > 0 };
  for (const listener of listeners) listener();
}

/** Registers an open modal named `name` (for logs); returns its unregistration. */
export function registerOpenModal(name: string): () => void {
  const token = Symbol(name);
  open.set(token, name);
  presenceLog.debug('modal opened', { name, open: [...open.values()] });
  publish();
  return () => {
    open.delete(token);
    presenceLog.debug('modal closed', { name, open: [...open.values()] });
    publish();
  };
}

/** Store contract for `useSyncExternalStore`. */
export const modalPresenceStore = {
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: (): ModalPresence => snapshot,
};

/** The names of the open modals, for log lines only. */
export function openModalNames(): readonly string[] {
  return [...open.values()];
}
