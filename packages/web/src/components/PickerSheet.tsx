import './PickerSheet.css';

import type { ReactNode } from 'react';

import { BottomSheet, type BottomSheetHeader } from '@/components/BottomSheet';
import { Button } from '@/components/Button';

/**
 * The optional confirm row of a pick. The confirm key is always the primary key and the one
 * secondary key is always a quiet ghost key (cancel, clear the filter): a pick never carries a
 * destructive confirmation (that is a decision card).
 */
export interface PickerSheetConfirm {
  readonly label: string;
  readonly disabled: boolean;
  readonly onConfirm: () => void;
  /** The pick is being submitted: the confirm key spins and the secondary key is held. */
  readonly loading?: boolean;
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
            {confirm.note !== undefined && <p className="picker-sheet-note">{confirm.note}</p>}
            <div className="picker-sheet-actions">
              {confirm.secondary !== undefined && (
                <Button
                  variant="ghost"
                  size="lg"
                  disabled={confirm.loading === true}
                  onClick={confirm.secondary.onClick}
                  data-testid={confirm.secondary.testId}
                >
                  {confirm.secondary.label}
                </Button>
              )}
              <Button
                size="lg"
                loading={confirm.loading === true}
                disabled={confirm.disabled}
                onClick={confirm.onConfirm}
                data-testid={confirm.testId}
              >
                {confirm.label}
              </Button>
            </div>
          </footer>
        )
      }
    >
      {children}
    </BottomSheet>
  );
}
