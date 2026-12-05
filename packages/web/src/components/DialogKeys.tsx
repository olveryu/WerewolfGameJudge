import './DialogKeys.css';

import { type ReactNode, useState } from 'react';

import { Button, type ButtonBaseProps } from '@/components/Button';
import { log } from '@/utils/logger';

const dialogKeysLog = log.extend('DialogKeys');

/** One key of a dialog's last row: the native button surface, minus what the row decides. */
export type DialogKey = Omit<
  ButtonBaseProps,
  'size' | 'tone' | 'fullWidth' | 'children' | 'onClick'
> & {
  readonly label: string;
  /** A promise keeps this key loading (and the other one disabled) until it settles. */
  readonly onPress: () => void | Promise<void>;
  /** `data-testid` and other data attributes (React's DOM types leave them out). */
  readonly [dataAttribute: `data-${string}`]: string | undefined;
  /**
   * Button's `tone` is a faction fill; a dialog key never takes it. How the confirm key is drawn is
   * the row's decision (`DialogKeysChoice.danger`), so no key object can carry it into Button.
   */
  readonly tone?: never;
};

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
export type DialogKeysSpec = {
  readonly size: 'md' | 'lg';
  /** A caption above the keys (what confirming does). */
  readonly note?: ReactNode;
} & DialogKeysChoice;

type KeySlot = 'confirm' | 'dismiss';

/**
 * The one implementation of a dialog's last row (decision cards, alerts, picks): the quiet ghost
 * way out first, the filled step last, one size. Only a way out: text-sized and centred. While a
 * key's promise runs the other key is held; a rejected promise is logged and leaves the dialog
 * open so the press can be retried (the callback presented its own failure).
 */
export function DialogKeys({ keys }: { readonly keys: DialogKeysSpec }) {
  const [pending, setPending] = useState<KeySlot | null>(null);

  const press = async (slot: KeySlot, label: string, onPress: DialogKey['onPress']) => {
    setPending(slot);
    try {
      await onPress();
    } catch (error) {
      dialogKeysLog.warn(`Dialog key "${label}" rejected; keeping the dialog open`, error);
    } finally {
      setPending(null);
    }
  };

  const render = (slot: KeySlot, key: DialogKey, variant: 'ghost' | 'primary' | 'danger') => {
    const { label, onPress, disabled, loading, ...rest } = key;
    return (
      <Button
        {...rest}
        variant={variant}
        size={keys.size}
        disabled={disabled === true || (pending !== null && pending !== slot)}
        loading={loading === true || pending === slot}
        onClick={() => void press(slot, label, onPress)}
      >
        {label}
      </Button>
    );
  };

  const { confirm, dismiss } = keys;
  return (
    <div className="dialog-keys">
      {keys.note !== undefined && <p className="dialog-keys-note">{keys.note}</p>}
      <div className="dialog-keys-row" data-layout={confirm === undefined ? 'quiet' : 'row'}>
        {dismiss !== undefined && render('dismiss', dismiss, 'ghost')}
        {confirm !== undefined &&
          render('confirm', confirm, keys.danger === true ? 'danger' : 'primary')}
      </div>
    </div>
  );
}
