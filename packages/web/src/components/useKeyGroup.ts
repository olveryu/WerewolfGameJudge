import { type FormEvent, useRef, useState } from 'react';

import { type KeyPress, type KeyPressState, resolveKeyPressState } from '@/components/keyPress';
import { log } from '@/utils/logger';

const keyGroupLog = log.extend('KeyGroup');

/** A group of keys whose async presses exclude each other (keyPress.ts). */
export interface KeyGroup<TKey extends string> {
  /** The key whose work is running, or null. */
  readonly pending: TKey | null;
  /**
   * Whether the group waits: a key's work or the outside work (`heldBy`) is running. Every key of
   * the group is held then, and so is the draft its work submits: the page wraps its fields in
   * `<fieldset disabled={keys.held}>` (the submit key outside it keeps its focus).
   */
  readonly held: boolean;
  /**
   * Binds key `key` (`label` names it in logs) to `onPress`: while the promise runs this key is
   * busy and the group's other keys are held. The callback presents its own failure; a rejection
   * is logged here and frees the group, so the press can be retried in place.
   */
  readonly key: (key: TKey, label: string, onPress: () => Promise<unknown>) => KeyPress;
  /**
   * What key `key` draws, for a key whose work starts after its press (the press opens a file
   * picker or a prompt, whose answer then starts `key(...)`'s `onClick`).
   */
  readonly state: (key: TKey) => KeyPressState;
  /** A key that starts no work of its own (it opens a step, a dialog) but waits for the group's. */
  readonly step: (onClick: () => void) => KeyPress;
  /**
   * Binds a form's submission to key `key`: `onSubmit` goes on the `<form>` (it runs after the
   * browser's own field validation), `state` on its `type="submit"` key, which then swallows the
   * click an Enter in a field dispatches at it while the submission runs.
   */
  readonly form: (
    key: TKey,
    label: string,
    onSubmit: () => Promise<unknown>,
  ) => { readonly onSubmit: (event: FormEvent) => void; readonly state: KeyPressState };
}

/** Work the group does not own but must wait for. */
export interface KeyGroupOptions {
  /**
   * Work in flight that no key of this group started (the page's own read of the data a refresh
   * key re-reads, a poll): while it runs every key of the group is held.
   */
  readonly heldBy: boolean;
}

/**
 * The owner of a screen's own async presses (the room's commands are owned by the room
 * submission instead, `commandKeyPress`). `scope` names the group in logs, e.g. 「反馈」.
 */
export function useKeyGroup<TKey extends string>(
  scope: string,
  options: KeyGroupOptions = { heldBy: false },
): KeyGroup<TKey> {
  const [pending, setPending] = useState<TKey | null>(null);
  // The render state lags a press by one commit; the ref is the group's own single-flight truth.
  const pendingRef = useRef<TKey | null>(null);

  const press = (key: TKey, label: string, onPress: () => Promise<unknown>) => {
    // Unreachable from the page: the running key swallows its presses and the others are
    // disabled. A press here means a key bypassed its KeyPress props.
    const running = pendingRef.current;
    if (running !== null) {
      keyGroupLog.error('key pressed while its group is in flight', { scope, key, label, running });
      throw new Error(
        `[FAIL-FAST] ${scope}: key "${label}" pressed while "${running}" is in flight`,
      );
    }
    pendingRef.current = key;
    setPending(key);
    let work: Promise<unknown>;
    try {
      work = onPress();
    } catch (error: unknown) {
      // A press that throws before it returns its promise is a bug: free the group, then fail fast.
      pendingRef.current = null;
      setPending(null);
      keyGroupLog.error('key press threw before starting its work', { scope, key, label, error });
      throw error;
    }
    void work
      .catch((error: unknown) => {
        keyGroupLog.warn('key press rejected; the group is free again', {
          scope,
          key,
          label,
          error,
        });
      })
      .finally(() => {
        pendingRef.current = null;
        setPending(null);
      });
  };

  // Outside work holds every key: it carries no pending key (keyPress.ts), unless a key's own
  // press is the one running (its refetch is also the outside read), which stays busy.
  const held = pending !== null || options.heldBy;
  const stateOf = (key: TKey) => resolveKeyPressState({ inFlight: held, pendingKey: pending }, key);

  return {
    pending,
    held,
    key: (key, label, onPress) => ({ ...stateOf(key), onClick: () => press(key, label, onPress) }),
    state: stateOf,
    step: (onClick) => ({ loading: false, disabled: held, onClick }),
    form: (key, label, onSubmit) => ({
      onSubmit: (event) => {
        event.preventDefault();
        press(key, label, onSubmit);
      },
      state: stateOf(key),
    }),
  };
}
