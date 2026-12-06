import './PickerSheet.css';

import type { ReactNode } from 'react';

import { BottomSheet, type BottomSheetHeader } from '@/components/BottomSheet';
import { DialogKeys } from '@/components/DialogKeys';

/**
 * The optional confirm row of a pick, drawn by `DialogKeys`. The confirm key is always the primary key and the one
 * secondary key is always a quiet ghost key (cancel, clear the filter): a pick never carries a
 * destructive confirmation (that is a decision card).
 */
export interface PickerSheetConfirm {
  readonly label: string;
  readonly disabled: boolean;
  /** A promise keeps the confirm key busy and the secondary key held until it settles. */
  readonly onConfirm: () => void | Promise<unknown>;
  /** Work the pick did not start (another room command) is in flight: both keys are held. */
  readonly heldBy?: boolean;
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
 * Overlay class 2, a pick (docs/DESIGN.md「浮层」): choose one or several from a list, or filter.
 * The user can always leave without picking (backdrop, Escape, cancel).
 */
export function PickerSheet({
  open,
  title,
  onClose,
  onExitComplete,
  confirm,
  header,
  testId,
  children,
}: {
  readonly open: boolean;
  /** Accessible name; also the visible heading when `header` is set. */
  readonly title: string;
  readonly onClose: () => void;
  /** After the exit has played (`useOverlayContent` releases held content here). */
  readonly onExitComplete?: () => void;
  readonly confirm?: PickerSheetConfirm;
  readonly header?: BottomSheetHeader;
  readonly testId?: string;
  readonly children: ReactNode;
}) {
  return (
    <BottomSheet
      open={open}
      title={title}
      onClose={onClose}
      onExitComplete={onExitComplete}
      header={header}
      testId={testId}
      footer={
        confirm === undefined ? undefined : (
          <footer className="picker-sheet-footer">
            <DialogKeys
              keys={{
                kind: 'confirm',
                size: 'lg',
                note: confirm.note,
                heldBy: confirm.heldBy,
                confirm: {
                  label: confirm.label,
                  disabled: confirm.disabled,
                  onPress: async () => {
                    await confirm.onConfirm();
                  },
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
            />
          </footer>
        )
      }
    >
      {children}
    </BottomSheet>
  );
}
