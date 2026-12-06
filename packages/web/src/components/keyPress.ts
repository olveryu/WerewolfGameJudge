/**
 * The one press-in-flight rule of the key family (docs/DESIGN.md「按键」): a key whose own async
 * work is running is busy, and every other key of its group is held until that work settles.
 *
 * - The busy key keeps its place in the focus order (`aria-busy` + `aria-disabled`, never native
 *   `disabled`, which would drop focus to the body mid-command) and swallows its own presses,
 *   including the click a form's implicit (Enter) submission dispatches at a submit key.
 * - The other keys of the group are natively `disabled`: focus is on the busy key, not on them.
 * - A key's look comes from the key component: busy reads exactly as unavailable (the dimmed
 *   disabled look); no spinner.
 *
 * Who owns the group's pending key: `useKeyGroup` for a screen's own requests, and the room's
 * single-flight submission (`pendingActionKey`, read through `commandKeyPress`) for room commands.
 * The one other owner is admin `CursorPager`, whose press starts a query transition rather than a
 * promise: it remembers the pressed key and reads in-flight from the query's placeholder state.
 * All project through `resolveKeyPressState`, so the owners cannot disagree on the rule.
 */
import type { MouseEvent } from 'react';

/** What a key of a group draws while some key of that group may be in flight. */
export interface KeyPressState {
  /** This key's own work is running. */
  readonly loading: boolean;
  /** Another key of the group is running. */
  readonly disabled: boolean;
}

/** A key bound to its group: spread onto a key component (`Button`, `IconButton`, `Pressable`, `Chip`, `ChoiceCard`). */
export interface KeyPress extends KeyPressState {
  readonly onClick: () => void;
}

/**
 * Key `key` of a group in which some work may be in flight. `pendingKey` names the key that
 * started it; work started by no key (a room command without an action key) holds every key.
 */
export function resolveKeyPressState(
  group: { readonly inFlight: boolean; readonly pendingKey: string | null },
  key: string,
): KeyPressState {
  return {
    loading: group.inFlight && group.pendingKey === key,
    disabled: group.inFlight && group.pendingKey !== key,
  };
}

/**
 * A key that starts no work of its own (a cancel, covering the dice cup) and waits with `press`:
 * held while `press`'s work or any other work of its group runs. The room's counterpart of
 * `keys.step`: a room key reads the room's single flight through a `commandKeyPress` beside it.
 */
export function stepOf(press: KeyPressState, onClick: () => void): KeyPress {
  return { loading: false, disabled: press.loading || press.disabled, onClick };
}

/**
 * A key whose work is confirmed first (a confirmation, a destructive alert): it draws `press`'s
 * state and its press calls `ask` with `press`'s own press, which the confirmation's key runs. The
 * confirmation only asks and closes; the work stays on this key, so this key shows it busy and
 * presents its failure. The one way a key asks before its work.
 */
export function confirmFirst(press: KeyPress, ask: (confirmed: () => void) => void): KeyPress {
  return { loading: press.loading, disabled: press.disabled, onClick: () => ask(press.onClick) };
}

/**
 * The attributes a key component puts on its native `<button>` for `loading`: busy and
 * unavailable to assistive technology, focusable, and its presses swallowed. The one
 * implementation every key component calls.
 */
export function busyKeyAttributes<TEvent extends MouseEvent<HTMLButtonElement>>(input: {
  readonly loading: boolean;
  readonly onClick: ((event: TEvent) => void) | undefined;
  readonly ariaBusy: boolean | 'true' | 'false' | undefined;
  readonly ariaDisabled: boolean | 'true' | 'false' | undefined;
}) {
  return {
    ariaBusy: input.loading || input.ariaBusy,
    ariaDisabled: input.loading || input.ariaDisabled,
    onClick: input.loading ? swallowPress : input.onClick,
  };
}

/**
 * A busy key's press does nothing; cancelling it also stops a `type="submit"` key, and the form's
 * implicit (Enter) submission, which dispatches its click at that key.
 */
function swallowPress(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}
