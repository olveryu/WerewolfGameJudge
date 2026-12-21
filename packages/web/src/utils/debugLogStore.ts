/**
 * debugLogStore — External store for debug log entries
 *
 * Provides the subscribe/getSnapshot contract consumed by `useSyncExternalStore`.
 * Module-level state — works before React mounts (transport writes arrive early).
 * No React, no service, no game state imports.
 */

import type { LogAttributes } from './logger';

export interface DebugLogEntry {
  id: number;
  timestamp: Date;
  message: string;
  level: 'log' | 'warn' | 'error' | 'debug';
  diagnostic?: LogAttributes;
}

const MAX_LOGS = 500;

// ── Module state ────────────────────────────────────────────────────────────

const buffer: DebugLogEntry[] = [];
let cursor = 0;
let visible = false;
let version = 0;

interface DebugLogSnapshot {
  logs: readonly DebugLogEntry[];
  visible: boolean;
  version: number;
}

let snapshot: DebugLogSnapshot | undefined;

const listeners = new Set<() => void>();

function emitChange(): void {
  version += 1;
  snapshot = undefined;
  for (const listener of listeners) {
    listener();
  }
}

// ── Public API ──────────────────────────────────────────────────────────────
/** External debug log store used before and after React mounts. */
export const debugLogStore = {
  /** useSyncExternalStore subscribe */
  subscribe(this: void, listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  /** useSyncExternalStore getSnapshot */
  getSnapshot(this: void): DebugLogSnapshot {
    // Copy only on demand, never mutate a snapshot already returned to React.
    snapshot ??= { logs: buffer.slice(cursor).concat(buffer.slice(0, cursor)), visible, version };
    return snapshot;
  },

  isVisible(this: void): boolean {
    return visible;
  },

  addLog(message: string, level: DebugLogEntry['level'], diagnostic?: LogAttributes): void {
    const entry: DebugLogEntry = {
      id: version + 1,
      timestamp: new Date(),
      message,
      level,
      ...(diagnostic === undefined ? {} : { diagnostic }),
    };

    buffer[cursor] = entry;
    cursor = (cursor + 1) % MAX_LOGS;
    emitChange();
  },

  clear(): void {
    buffer.length = 0;
    cursor = 0;
    emitChange();
  },

  setVisible(nextVisible: boolean): void {
    if (visible === nextVisible) return;
    visible = nextVisible;
    emitChange();
  },

  toggleVisibility(): void {
    visible = !visible;
    emitChange();
  },
} as const;
