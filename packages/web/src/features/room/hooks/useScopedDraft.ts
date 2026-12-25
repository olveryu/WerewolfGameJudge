/**
 * useScopedDraft — scoped local persistence for unconfirmed UI choices.
 *
 * A draft (a night-action seat pick, a panel's step, a notepad) survives
 * a reload only for the exact scope that produced it. The caller names
 * the scope as a flat record (step id, actor seat, round nonce, seat
 * count…); when any field changes, the stored draft is stale and is
 * cleared, never carried over. A stored envelope that fails the caller's
 * `schema` is logged and cleared (`services/infra/discardableEntry`) — the
 * draft is unconfirmed UI state, so a corrupt or older-format value is
 * discarded, not repaired. Both removals run in an Effect after a pure
 * read. Writing a value the `schema` rejects is a bug and throws.
 *
 * One storage slot per (namespace, user, room): a newer scope in the
 * same room overwrites the older draft, so a room never accumulates
 * stale slots. A draft equal to `initial` removes the slot. Storage
 * access lives in `services/scopedDraftStore`.
 *
 * `schema` and `initial` are part of the read identity: pass stable
 * references (module constants), not inline literals.
 */

import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react';
import type { z } from 'zod';

import {
  defaultScopedDraftStorage,
  readScopedDraft,
  type ScopedDraftStorage,
  scopedDraftStorageKey,
  writeScopedDraft,
} from '../services/scopedDraftStore';
import { usePickerLifetime } from './usePickerLifetime';

export type { ScopedDraftStorage } from '../services/scopedDraftStore';

export type ScopedDraftScope = Readonly<Record<string, string | number | null>>;

export interface ScopedDraftOptions<T> {
  /** Draft family, e.g. 'werewolf:night-action'. */
  readonly namespace: string;
  readonly userId: string;
  readonly roomId: string;
  /** Every field that invalidates the draft when it changes. */
  readonly scope: ScopedDraftScope;
  /** The empty draft; a draft equal to it removes the slot. */
  readonly initial: T;
  /** Strict schema for a stored value: rejects anything this build would not write. */
  readonly schema: z.ZodType<T>;
  /** Runs once when a stored draft was unreadable and is gone; a stale one is no loss. */
  readonly onDiscarded?: () => void;
  /** Storage override for tests. */
  readonly draftStorage?: ScopedDraftStorage;
}

export interface ScopedDraft<T> {
  readonly draft: T;
  /** Replace the draft; the slot is written on the next effect. */
  readonly setDraft: (value: T) => void;
  /** Derive the next draft from the current one. */
  readonly updateDraft: (update: (current: T) => T) => void;
  /** Reset to `initial` (removes the slot). */
  readonly clear: () => void;
}

export function useScopedDraft<T>(options: ScopedDraftOptions<T>): ScopedDraft<T> {
  const { namespace, userId, roomId, scope, initial, schema } = options;
  const draftStorage = options.draftStorage ?? defaultScopedDraftStorage;
  const storageKey = scopedDraftStorageKey({ namespace, userId, roomId });
  const scopeKey = canonicalJson(scope);
  const { openingKey, isCurrentPicker } = usePickerLifetime(JSON.stringify([storageKey, scopeKey]));
  const initialKey = canonicalJson(initial);

  // The read is pure (render must be); removing a stale or discarded slot is
  // a side effect and runs in the Effect below, as on main.
  const loaded = useMemo(
    () => readScopedDraft(draftStorage, { namespace, userId, roomId }, scopeKey, initial, schema),
    [draftStorage, namespace, userId, roomId, scopeKey, initial, schema],
  );
  // The in-memory edit belongs to one scope; a scope change drops it so the
  // storage slot (already cleared as stale) is the only truth for the new
  // scope — and for the old one, should it come back.
  const [edited, setEdited] = useState<{ readonly openingKey: number; readonly value: T } | null>(
    null,
  );
  if (edited !== null && edited.openingKey !== openingKey) setEdited(null);
  const draft = edited !== null && edited.openingKey === openingKey ? edited.value : loaded.value;

  const reportDiscarded = useEffectEvent(() => options.onDiscarded?.());
  useEffect(() => {
    if (loaded.discard?.() === true) reportDiscarded();
  }, [loaded]);

  useEffect(() => {
    if (edited === null || edited.openingKey !== openingKey) return;
    if (canonicalJson(edited.value) === initialKey) {
      draftStorage.remove(storageKey);
      return;
    }
    writeScopedDraft(draftStorage, { namespace, userId, roomId }, scopeKey, edited.value, schema);
  }, [
    draftStorage,
    edited,
    initialKey,
    namespace,
    openingKey,
    roomId,
    schema,
    scopeKey,
    storageKey,
    userId,
  ]);

  const updateDraft = useCallback(
    (update: (current: T) => T) => {
      if (!isCurrentPicker()) return;
      setEdited((current) => {
        const base =
          current !== null && current.openingKey === openingKey ? current.value : loaded.value;
        return { openingKey, value: update(base) };
      });
    },
    [isCurrentPicker, loaded.value, openingKey],
  );

  const setDraft = useCallback((value: T) => updateDraft(() => value), [updateDraft]);

  const clear = useCallback(() => setDraft(initial), [initial, setDraft]);

  return { draft, setDraft, updateDraft, clear };
}
