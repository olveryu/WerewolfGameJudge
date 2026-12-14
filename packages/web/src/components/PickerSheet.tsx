import './PickerSheet.css';

import type { ReactNode } from 'react';

import { BottomSheet, BottomSheetBody, type BottomSheetHeader } from '@/components/BottomSheet';
import { DialogKeys } from '@/components/DialogKeys';
import { type GroupHold, useGroupHold } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';

/**
 * The optional confirm row of a pick, drawn by `DialogKeys`. The confirm key is always the primary key and the one
 * secondary key is always a quiet ghost key (cancel, clear the filter): a pick never carries a
 * destructive confirmation (that is a decision card).
 */
export interface PickerSheetConfirm {
  readonly label: string;
  readonly disabled: boolean;
  /**
   * The confirm key: a submit key of the caller's group (busy while its work runs, held while the
   * group's other work runs, read from the group's provider), or an open key.
   */
  readonly press:
    | { readonly submit: SubmitKey; readonly onPress?: never }
    | { readonly onPress: () => void; readonly submit?: never };
  readonly secondary?: {
    readonly label: string;
    readonly onClick: () => void;
    readonly testId?: string;
  };
  /** One line of caller copy above the keys. */
  readonly note?: string;
  readonly testId?: string;
}

/**
 * Where a pick's children go: under a header (the header draws the sheet's scrolling body), or
 * headerless, either laid out by the children themselves or, with `body`, in the sheet's own
 * scrolling body. A header and `body` (or an own title) together do not type-check.
 */
type PickerSheetLayout =
  | {
      readonly header: BottomSheetHeader;
      readonly body?: never;
      readonly ownTitle?: never;
    }
  | {
      readonly header?: never;
      /**
       * For a pick whose content is a plain scrolling column (the room menu): draw the children in
       * the sheet's own scrolling body (`BottomSheetBody`, the body a sheet with a header draws
       * them in). Omitted: the pick lays its children out itself.
       */
      readonly body?: { readonly testId?: string };
      /** The children draw the visible title as `SheetTitle` (`BottomSheet` `ownTitle`). */
      readonly ownTitle?: boolean;
    };

type PickerSheetProps = PickerSheetLayout & {
  readonly open: boolean;
  /** The heading with `header`, else the `aria-label`; with `ownTitle` a name for logs only. */
  readonly title: string;
  readonly onClose: () => void;
  /** After the exit has played (`useOverlayContent` releases held content here). */
  readonly onExitComplete?: () => void;
  readonly confirm?: PickerSheetConfirm;
  /**
   * Work of the enclosing key group whose outcome the sheet shows (its confirm key's request), as
   * `DecisionDialog` `heldBy`: while it holds, Escape, the backdrop and the drag do not dismiss,
   * and the secondary key draws held. Omitted: the sheet's ways out never wait.
   */
  readonly heldBy?: GroupHold;
  /** `BottomSheet` `initialFocus`: the element focused on opening (a list). */
  readonly initialFocus?: () => HTMLElement | null;
  /** `BottomSheet` `finalFocus`: the element focused after closing (the key that opened it). */
  readonly finalFocus?: () => HTMLElement | null;
  readonly testId?: string;
  readonly children: ReactNode;
};

/**
 * A pick (docs/DESIGN.md「浮层」): choose one or several from a list, or filter. On a phone it is
 * a bottom sheet as tall as its content. The user can leave without picking (backdrop, Escape, a
 * drag down, cancel) unless `heldBy` holds: then every way out waits for that work to settle.
 */
export function PickerSheet({
  open,
  title,
  onClose,
  onExitComplete,
  confirm,
  header,
  heldBy,
  initialFocus,
  finalFocus,
  testId,
  body,
  ownTitle,
  children,
}: PickerSheetProps) {
  const isHeld = useGroupHold('PickerSheet', heldBy);
  return (
    <BottomSheet
      open={open}
      title={title}
      // Called without BottomSheet's `via`: a caller's function with an optional parameter
      // must not receive it.
      onClose={() => onClose()}
      onExitComplete={onExitComplete}
      header={header}
      ownTitle={ownTitle}
      held={isHeld}
      testId={testId}
      initialFocus={initialFocus}
      finalFocus={finalFocus}
      height="fit"
      footer={
        confirm === undefined ? undefined : (
          <footer className="picker-sheet-footer">
            <DialogKeys
              keys={{
                kind: 'confirm',
                size: 'lg',
                note: confirm.note,
                confirm: {
                  ...confirm.press,
                  label: confirm.label,
                  disabled: confirm.disabled,
                  'data-testid': confirm.testId,
                },
                dismiss:
                  confirm.secondary === undefined
                    ? undefined
                    : {
                        label: confirm.secondary.label,
                        onPress: confirm.secondary.onClick,
                        'data-testid': confirm.secondary.testId,
                      },
              }}
              isDismissHeld={isHeld}
            />
          </footer>
        )
      }
    >
      {body === undefined ? (
        children
      ) : (
        <BottomSheetBody hasFooter={confirm !== undefined} testId={body.testId}>
          {children}
        </BottomSheetBody>
      )}
    </BottomSheet>
  );
}
