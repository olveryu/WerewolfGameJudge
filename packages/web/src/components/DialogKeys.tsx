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
};

/** The one filled key: the step itself (`danger`: a step that cannot be undone, drawn red). */
export type DialogConfirm = DialogKey & { readonly tone: 'default' | 'danger' };

/**
 * Which keys end a dialog: at most one filled key and one quiet way out, by type. Equal answers
 * (approve / oppose) are `ChoiceCard`s in the body, never keys; a dialog without keys does not
 * use this row (`DecisionActions` `auto`).
 */
export type DialogKeysChoice =
  | { readonly kind: 'confirm'; readonly confirm: DialogConfirm; readonly dismiss?: DialogKey }
  | { readonly kind: 'dismiss'; readonly dismiss: DialogKey; readonly confirm?: never };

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
  // `tone` names the confirm's variant here; Button's own `tone` (a faction fill) must not get it.
  const confirmKey = confirm === undefined ? undefined : withoutTone(confirm);
  return (
    <div className="dialog-keys">
      {keys.note !== undefined && <p className="dialog-keys-note">{keys.note}</p>}
      <div className="dialog-keys-row" data-layout={confirm === undefined ? 'quiet' : 'row'}>
        {dismiss !== undefined && render('dismiss', dismiss, 'ghost')}
        {confirmKey !== undefined &&
          render('confirm', confirmKey.key, confirmKey.tone === 'danger' ? 'danger' : 'primary')}
      </div>
    </div>
  );
}

function withoutTone({ tone, ...key }: DialogConfirm): {
  readonly tone: DialogConfirm['tone'];
  readonly key: DialogKey;
} {
  return { tone, key };
}
