/**
 * The key family's two kinds of key and its one look table (docs/DESIGN.md「按键」).
 *
 * - A submit key (`SubmitKey`) runs async work (`action`) under its `key` in a key group: while
 *   that work runs it is busy and the group's other submit keys are held. It reads its group from
 *   context (`useSubmitKey`, keyGroup.tsx), the way `useFormStatus` reads its form, so no layer
 *   hands it an in-flight flag.
 * - An open key carries a plain `onClick: () => void` (it opens a dialog, a page or a panel, or
 *   moves between a dialog's steps). Its spec (`KeySpec` open branch) carries no group and no look:
 *   the key itself does not read its group. An open key that edits a draft is frozen from outside,
 *   by the `DraftFieldset` it sits in (below).
 *
 * Unavailable for a reason of the game or the page (not your turn, empty text, out of time) is a
 * key's own business state (`disabled`, a blocked reason). Unavailable because other work of its
 * group runs is derived from the group only, through `keyLookOf` below (`KeyGroup.lookOf`). A field
 * or a key that edits what a submit key sends is not a third kind of key: it sits in the draft's
 * `DraftFieldset`, which the native `<fieldset disabled>` freezes while the work runs.
 */
import type { MouseEvent } from 'react';

/** A key that submits: `action` is its work, `key` names it in its group, `label` in the UI. */
export interface SubmitKey {
  readonly key: string;
  readonly label: string;
  /**
   * The work. It presents its own failure; a rejection is logged by the group and frees it, so
   * the press can be retried in place.
   */
  readonly action: () => Promise<unknown>;
  /**
   * Asks before the work (a confirmation, a file picker, a prompt): the key's press calls `ask`,
   * whose answer calls `run`. The work stays on this key, so this key shows it busy and presents
   * its failure.
   */
  readonly ask?: (run: () => void) => void;
}

/** What a key group has in flight: whether work runs, and which key started it (null: no key). */
export interface KeyGroupFlight {
  readonly inFlight: boolean;
  readonly pendingKey: string | null;
}

export const IDLE_KEY_GROUP_FLIGHT: KeyGroupFlight = { inFlight: false, pendingKey: null };

/**
 * How a submit key draws against its group's flight: the three static looks (the constructor is
 * private, so there are no others). Which one a key draws is the table below's answer, read
 * through `KeyGroup.lookOf` / `useSubmitKey`; a renderer that routes a submit key's press itself
 * passes that answer on (`KeyPressProps.look`).
 */
export class KeyLook {
  /** This key's own work runs: dimmed, focus kept, `aria-busy` + `aria-disabled`, presses swallowed. */
  static readonly busy = new KeyLook(true, false);
  /** Another key of the group runs: dimmed and not pressable. */
  static readonly held = new KeyLook(false, true);
  /** Nothing of the group runs. */
  static readonly idle = new KeyLook(false, false);

  private constructor(
    readonly busy: boolean,
    readonly held: boolean,
  ) {}
}

/** Where a key stands against its group's flight. */
type KeyFlightRelation = 'own' | 'other' | 'none';

/** The one look table: (the group's pending key, this key) → look. */
const KEY_LOOKS = {
  own: KeyLook.busy,
  other: KeyLook.held,
  none: KeyLook.idle,
} as const satisfies Record<KeyFlightRelation, KeyLook>;

function relationOf(flight: KeyGroupFlight, key: string): KeyFlightRelation {
  if (!flight.inFlight) return 'none';
  return flight.pendingKey === key ? 'own' : 'other';
}

/** The look of submit key `key` in a group whose flight is `flight`. */
export function keyLookOf(flight: KeyGroupFlight, key: string): KeyLook {
  return KEY_LOOKS[relationOf(flight, key)];
}

/**
 * The attributes a key component puts on its native `<button>` for a busy look: busy and
 * unavailable to assistive technology, focusable, and its presses swallowed. The one
 * implementation every key component calls.
 */
export function busyKeyAttributes<TEvent extends MouseEvent<HTMLButtonElement>>(input: {
  readonly busy: boolean;
  readonly onClick: ((event: TEvent) => void) | undefined;
  readonly ariaBusy: boolean | 'true' | 'false' | undefined;
  readonly ariaDisabled: boolean | 'true' | 'false' | undefined;
}) {
  return {
    ariaBusy: input.busy || input.ariaBusy,
    ariaDisabled: input.busy || input.ariaDisabled,
    onClick: input.busy ? swallowPress : input.onClick,
  };
}

/**
 * A busy key's press does nothing; cancelling it also stops a `type="submit"` key, and the form's
 * implicit (Enter) submission, which dispatches its click at that key.
 */
function swallowPress(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}

/**
 * A key a component draws for its caller (a stepper's −/+, a retry key, a dialog's step): a
 * submit key read from its group, or an open key, each with its own business `disabled`.
 */
export type KeySpec =
  | { readonly submit: SubmitKey; readonly onClick?: never; readonly disabled?: boolean }
  | { readonly onClick: () => void; readonly submit?: never; readonly disabled?: boolean };
