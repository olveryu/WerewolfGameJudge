import './DialogKeys.css';

import type { ReactNode } from 'react';

import { Button, type ButtonBaseProps } from '@/components/Button';
import type { KeyPress, KeyPressState } from '@/components/keyPress';
import { useKeyGroup } from '@/components/useKeyGroup';

/** One key of a dialog's last row: the native button surface, minus what the row decides. */
export type DialogKey = Omit<
  ButtonBaseProps,
  'size' | 'tone' | 'fullWidth' | 'children' | 'onClick'
> & {
  readonly label: string;
  /** A promise keeps this key loading (and the other one disabled) until it settles. */
  readonly onPress: () => void | Promise<unknown>;
  /** `data-testid` and other data attributes (React's DOM types leave them out). */
  readonly [dataAttribute: `data-${string}`]: string | undefined;
  /**
   * Button's `tone` is a faction fill; a dialog key never takes it. How the confirm key is drawn is
   * the row's decision (`DialogKeysChoice.danger`), so no key object can carry it into Button.
   */
  readonly tone?: never;
};

/**
 * The filled key of a row whose step is a form's submission (`submitDialogKey`): it submits the
 * form named by `form`, whose onSubmit (a `useKeyGroup` `form`) does the work, so it has no press
 * of its own and draws the form's state.
 */
export type DialogSubmitKey = KeyPressState & {
  readonly label: string;
  readonly type: 'submit';
  readonly form: string;
};

/**
 * A dialog key owned by the caller's own group (a `useKeyGroup` key or step, a room command's
 * `commandKeyPress`): the row draws the caller's state as is and its press returns no promise, so
 * the row's own group never holds it twice.
 */
export function pressDialogKey(press: KeyPress): {
  readonly loading: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
} {
  return { loading: press.loading, disabled: press.disabled, onPress: press.onClick };
}

/**
 * A dialog key that submits the form `form` (a `useKeyGroup` `form`, whose onSubmit sends the
 * request): the row draws the form's state and the native submission is the only press.
 */
export function submitDialogKey(
  form: string,
  state: KeyPressState,
): Omit<DialogSubmitKey, 'label'> {
  return { type: 'submit', form, loading: state.loading, disabled: state.disabled };
}

/**
 * Which keys end a dialog: at most one filled key and one quiet way out, by type. Equal answers
 * (approve / oppose) are `ChoiceCard`s in the body, never keys; a dialog without keys does not
 * use this row (`DecisionActions` `auto`).
 */
export type DialogKeysChoice =
  | {
      readonly kind: 'confirm';
      /** The one filled key: the step itself. */
      readonly confirm: DialogKey;
      readonly dismiss?: DialogKey;
      /** A step that cannot be undone: the filled key is drawn red. */
      readonly danger?: boolean;
    }
  | {
      readonly kind: 'dismiss';
      readonly dismiss: DialogKey;
      readonly confirm?: never;
      readonly danger?: never;
    };

/** A dialog's last row: the keys, their size and an optional caption above them. */
type DialogKeysRow = {
  readonly size: 'md' | 'lg';
  /** A caption above the keys (what confirming does). */
  readonly note?: ReactNode;
  /**
   * Work this row did not start is in flight (a room command another key submitted): both keys
   * are held. A key whose own press is running stays busy (useKeyGroup `heldBy`).
   */
  readonly heldBy?: boolean;
};

/** An alert's last row: an alert answers, it never submits a form. */
export type AlertKeysSpec = DialogKeysRow & DialogKeysChoice;

/** A dialog's last row: an alert's keys, or a way out beside a form's submission. */
export type DialogKeysSpec = DialogKeysRow &
  (
    | DialogKeysChoice
    | {
        /** A form's submission is the step; only a dialog row (never an alert) submits a form. */
        readonly kind: 'submit';
        readonly submit: DialogSubmitKey;
        readonly dismiss?: DialogKey;
        readonly danger?: boolean;
      }
  );

type KeySlot = 'confirm' | 'dismiss';

/**
 * The one implementation of a dialog's last row (decision cards, alerts, picks): the quiet ghost
 * way out first, the filled step last, one size. Only a way out: text-sized and centred. While a
 * key's promise runs the other key is held; a rejected promise is logged and leaves the dialog
 * open so the press can be retried (the callback presented its own failure).
 */
export function DialogKeys({ keys }: { readonly keys: DialogKeysSpec }) {
  const group = useKeyGroup<KeySlot>('DialogKeys', { heldBy: keys.heldBy === true });

  const render = (slot: KeySlot, key: DialogKey, variant: 'ghost' | 'primary' | 'danger') => {
    const { label, onPress, disabled, loading, ...rest } = key;
    const press = group.key(slot, label, async () => {
      await onPress();
    });
    return (
      <Button
        {...rest}
        variant={variant}
        size={keys.size}
        disabled={disabled === true || press.disabled}
        loading={loading === true || press.loading}
        onClick={press.onClick}
      >
        {label}
      </Button>
    );
  };

  const { dismiss } = keys;
  const filledVariant = keys.danger === true ? 'danger' : 'primary';
  const filled =
    keys.kind === 'submit' ? (
      <Button
        type="submit"
        form={keys.submit.form}
        variant={filledVariant}
        size={keys.size}
        disabled={keys.submit.disabled || group.held}
        loading={keys.submit.loading}
      >
        {keys.submit.label}
      </Button>
    ) : (
      keys.confirm !== undefined && render('confirm', keys.confirm, filledVariant)
    );
  return (
    <div className="dialog-keys">
      {keys.note !== undefined && <p className="dialog-keys-note">{keys.note}</p>}
      <div className="dialog-keys-row" data-layout={filled === false ? 'quiet' : 'row'}>
        {dismiss !== undefined && render('dismiss', dismiss, 'ghost')}
        {filled}
      </div>
    </div>
  );
}
