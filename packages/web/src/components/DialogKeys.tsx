import './DialogKeys.css';

import type { ReactNode, Ref } from 'react';

import { Button, type ButtonBaseProps } from '@/components/Button';
import type { SubmitKey } from '@/components/keyPress';

/** One key of a dialog's last row: the native button surface, minus what the row decides. */
export type DialogKey = Omit<
  ButtonBaseProps,
  'size' | 'tone' | 'fullWidth' | 'children' | 'type' | 'form'
> & {
  readonly label: string;
  /** `data-testid` and other data attributes (React's DOM types leave them out). */
  readonly [dataAttribute: `data-${string}`]: string | undefined;
  /**
   * Button's `tone` is a faction fill; a dialog key never takes it. How the confirm key is drawn is
   * the row's decision (`DialogKeysChoice.danger`), so no key object can carry it into Button.
   */
  readonly tone?: never;
} & (
    | {
        /**
         * A submit key of the caller's group (a page's `useKeyGroup`, a room command's
         * `commandSubmitKey`): it reads its look from that group's provider above the dialog.
         */
        readonly submit: SubmitKey;
        readonly onPress?: never;
      }
    | {
        /** An open key: it closes the dialog or opens the next one, and is always pressable. */
        readonly onPress: () => void;
        readonly submit?: never;
      }
  );

/**
 * The filled key of a row whose step is a form's submission: it submits the form named by `form`,
 * whose onSubmit (a `useKeyGroup` `form` bound to the same `submit`) does the work, so its press
 * is the form's submission and it reads its look from the group.
 */
export interface DialogSubmitKey {
  readonly label: string;
  readonly form: string;
  readonly submit: SubmitKey;
  readonly disabled?: boolean;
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

/**
 * The one implementation of a dialog's last row (decision cards, alerts, picks): the quiet ghost
 * way out first, the filled step last, one size. Only a way out: text-sized and centred. A submit
 * key draws its group's look (keyGroup.tsx); the row keeps no flight of its own.
 */
export function DialogKeys({
  keys,
  isDismissHeld = false,
  className,
  ref,
  testId,
}: {
  readonly keys: DialogKeysSpec;
  /** A host's own class and ref for the row (`DecisionDialog` pins it, pinnedEndRow.ts). */
  readonly className?: string;
  readonly ref?: Ref<HTMLDivElement>;
  /** The row's test id (`TESTIDS.decisionDialogKeys`). */
  readonly testId?: string;
  /**
   * The dialog is held by its group's work (`DecisionDialog` / `PickerSheet` `heldBy`): its way
   * out waits.
   */
  readonly isDismissHeld?: boolean;
}) {
  const render = (key: DialogKey, variant: 'ghost' | 'primary' | 'danger') => {
    const { label, onPress, submit, ...rest } = key;
    return submit === undefined ? (
      <Button {...rest} variant={variant} size={keys.size} onClick={onPress}>
        {label}
      </Button>
    ) : (
      <Button {...rest} variant={variant} size={keys.size} submit={submit}>
        {label}
      </Button>
    );
  };

  const { dismiss: dismissKey } = keys;
  const dismiss =
    dismissKey === undefined || !isDismissHeld ? dismissKey : { ...dismissKey, disabled: true };
  const filledVariant = keys.danger === true ? 'danger' : 'primary';
  const filled =
    keys.kind === 'submit' ? (
      <Button
        type="submit"
        form={keys.submit.form}
        variant={filledVariant}
        size={keys.size}
        disabled={keys.submit.disabled}
        submit={keys.submit.submit}
      >
        {keys.submit.label}
      </Button>
    ) : (
      keys.confirm !== undefined && render(keys.confirm, filledVariant)
    );
  return (
    <div
      ref={ref}
      className={className === undefined ? 'dialog-keys' : `dialog-keys ${className}`}
      data-testid={testId}
    >
      {keys.note !== undefined && <p className="dialog-keys-note">{keys.note}</p>}
      <div className="dialog-keys-row" data-layout={filled === false ? 'quiet' : 'row'}>
        {dismiss !== undefined && render(dismiss, 'ghost')}
        {filled}
      </div>
    </div>
  );
}
