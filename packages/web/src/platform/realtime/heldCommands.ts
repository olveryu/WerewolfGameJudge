/**
 * Held commands — the room commands waiting for a live link, published by `CommandOutbox` and
 * read by the one notice that tells the user about them (`HeldCommandNoticeHost`).
 */

/** One command the outbox holds until the link is live; `label` is its Chinese name. */
export interface HeldCommand {
  readonly commandId: string;
  readonly label: string;
}

export const NO_HELD_COMMANDS: readonly HeldCommand[] = Object.freeze([]);

/** The commands held now, as a `useSyncExternalStore` source. One room link is active at a time. */
export interface HeldCommandsStore {
  readonly getSnapshot: () => readonly HeldCommand[];
  readonly subscribe: (listener: () => void) => () => void;
  /** Replace the held commands with the active link's current list. */
  readonly publish: (commands: readonly HeldCommand[]) => void;
}

export function createHeldCommandsStore(): HeldCommandsStore {
  const listeners = new Set<() => void>();
  let current = NO_HELD_COMMANDS;
  return {
    getSnapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    publish: (commands) => {
      current = commands;
      for (const listener of listeners) listener();
    },
  };
}
