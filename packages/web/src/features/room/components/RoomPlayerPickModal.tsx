import './RoomPlayerPickModal.css';

import type { KeyboardEvent, ReactNode } from 'react';
import { useState } from 'react';

import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/Button';
import { CenterDialog } from '@/components/CenterDialog';
import { IonIcon, type IoniconName } from '@/components/icons/IonIcon';
import IconCheckmark from '~icons/ion/checkmark';

/**
 * How many seats the sheet takes: exactly `size` (a team or a nominee), any number (an access
 * list, possibly empty), or a single choice (an award).
 */
export type RoomPlayerPickMode =
  | { readonly kind: 'exact'; readonly size: number }
  | { readonly kind: 'any' }
  | { readonly kind: 'single' };

/**
 * Decorative mark drawn before the title, sized to the title and hidden from screen readers.
 * `tone` picks a theme hue; without it the mark takes the title's colour.
 */
export interface RoomPlayerPickTitleIcon {
  readonly name: IoniconName;
  readonly tone?: 'warning';
}

/**
 * The shell around the one pick list. `sheet`: a bottom sheet with its own title row and the
 * selection count (in-round actions such as a team pick). `dialog`: the shared centred dialog,
 * whose heading, hint line and optional close key are the dialog's own (end-of-game picks such as
 * the MVP vote and review access); it has no count line, so a caller needing one puts it in the
 * confirm label.
 */
export type RoomPlayerPickPresentation = 'sheet' | 'dialog';

export interface RoomPlayerPickOption {
  readonly seat: number;
  readonly label: string;
  readonly tag: string | null;
  readonly isPreselected: boolean;
  readonly disabledReason: string | null;
}

function countLabel(mode: RoomPlayerPickMode, picked: number): string | null {
  switch (mode.kind) {
    case 'exact':
      return `已选 ${picked}/${mode.size}`;
    case 'any':
      return `已选 ${picked}`;
    case 'single':
      return null;
  }
}

function canConfirm(mode: RoomPlayerPickMode, picked: number): boolean {
  switch (mode.kind) {
    case 'exact':
      return picked === mode.size;
    case 'any':
      return true;
    case 'single':
      return picked === 1;
  }
}

const NEXT_KEYS = new Set(['ArrowDown', 'ArrowRight']);
const PREVIOUS_KEYS = new Set(['ArrowUp', 'ArrowLeft']);

/**
 * Radio-group keys (WAI-ARIA APG radio group): arrows move to the next or previous enabled seat,
 * wrapping, and select it; Home/End jump to the first/last. Returns the seat to select, or null.
 */
function seatForRadioKey(
  key: string,
  enabledSeats: readonly number[],
  current: number,
): number | null {
  const last = enabledSeats.length - 1;
  if (last < 0) return null;
  const index = enabledSeats.indexOf(current);
  if (key === 'Home') return enabledSeats[0] ?? null;
  if (key === 'End') return enabledSeats[last] ?? null;
  if (NEXT_KEYS.has(key)) return enabledSeats[index >= last ? 0 : index + 1] ?? null;
  if (PREVIOUS_KEYS.has(key)) return enabledSeats[index <= 0 ? last : index - 1] ?? null;
  return null;
}

/** Shared seat picker; callers supply the shell, eligibility and game-specific copy. */
export function RoomPlayerPickModal({
  presentation,
  title,
  titleIcon,
  hint,
  mode,
  initialSelection,
  players,
  isSubmitting,
  confirmLabel,
  cancelLabel = '取消',
  intro,
  footerNote,
  closeLabel,
  onConfirm,
  onClose,
  testIds,
}: {
  readonly presentation: RoomPlayerPickPresentation;
  readonly title: string;
  readonly titleIcon?: RoomPlayerPickTitleIcon;
  /** One line under the title saying what to pick. */
  readonly hint?: string;
  readonly mode: RoomPlayerPickMode;
  readonly initialSelection: readonly number[];
  readonly players: readonly RoomPlayerPickOption[];
  readonly isSubmitting: boolean;
  /** Confirm key copy; a function receives the current selection size. */
  readonly confirmLabel: string | ((picked: number) => string);
  readonly cancelLabel?: string;
  /** Caller content between the hint and the list (for example what the pick awards). */
  readonly intro?: ReactNode;
  /** One line of caller copy above the keys. */
  readonly footerNote?: string;
  /** `dialog` only: accessible name of the corner close key; without it the dialog has none. */
  readonly closeLabel?: string;
  readonly onConfirm: (seats: readonly number[]) => void;
  readonly onClose: () => void;
  readonly testIds: {
    readonly modal: string;
    readonly count?: string;
    readonly row: (seat: number) => string;
    readonly cancel?: string;
    readonly confirm?: string;
  };
}) {
  const [selection, setSelection] = useState<readonly number[]>(initialSelection);
  const [fullHint, setFullHint] = useState<string | null>(null);
  const toggle = (seat: number) => {
    if (mode.kind === 'single') {
      setSelection([seat]);
    } else if (selection.includes(seat)) {
      setSelection(selection.filter((picked) => picked !== seat));
      setFullHint(null);
    } else if (mode.kind === 'exact' && selection.length >= mode.size) {
      setFullHint('已满员，取消已选座位后再选。');
    } else {
      setSelection([...selection, seat]);
      setFullHint(null);
    }
  };
  const count = countLabel(mode, selection.length);
  const isRadio = mode.kind === 'single';
  const enabledSeats = isRadio
    ? players
        .filter((player) => !isSubmitting && player.disabledReason === null)
        .map((player) => player.seat)
    : [];
  /** The one Tab stop of a radio group: the checked seat, else the first enabled one. */
  const tabStopSeat = enabledSeats.find((seat) => selection.includes(seat)) ?? enabledSeats[0];
  const onRadioKeyDown = (event: KeyboardEvent<HTMLButtonElement>, seat: number) => {
    const next = seatForRadioKey(event.key, enabledSeats, seat);
    if (next === null) return;
    event.preventDefault();
    setSelection([next]);
    const group = event.currentTarget.parentElement;
    group?.querySelector<HTMLButtonElement>(`[data-seat="${next}"]`)?.focus();
  };
  const titleMark = titleIcon !== undefined && (
    <IonIcon
      name={titleIcon.name}
      className="room-player-pick-title-icon"
      data-tone={titleIcon.tone}
      aria-hidden
    />
  );
  /** Sheet keys span the thumb zone; dialog keys keep the centred card's standard size. */
  const actionSize = presentation === 'sheet' ? 'lg' : 'md';
  const content = (
    <>
      {intro}
      <div
        className="room-player-pick-list"
        role={isRadio ? 'radiogroup' : 'group'}
        aria-label={title}
      >
        {players.map((player) => {
          const checked = selection.includes(player.seat);
          return (
            <button
              key={player.seat}
              type="button"
              role={isRadio ? 'radio' : 'checkbox'}
              aria-checked={checked}
              className="room-player-pick-row"
              disabled={isSubmitting || player.disabledReason !== null}
              tabIndex={isRadio ? (player.seat === tabStopSeat ? 0 : -1) : undefined}
              data-seat={player.seat}
              data-testid={testIds.row(player.seat)}
              onClick={() => toggle(player.seat)}
              onKeyDown={isRadio ? (event) => onRadioKeyDown(event, player.seat) : undefined}
            >
              <span className="room-player-pick-checkbox" aria-hidden>
                {checked && <IconCheckmark />}
              </span>
              <span className="room-player-pick-label">{player.label}</span>
              {player.tag !== null && <span className="room-player-pick-tag">{player.tag}</span>}
              {player.isPreselected && (
                <span className="room-player-pick-tag" data-preselected>
                  预选
                </span>
              )}
              {player.disabledReason !== null && (
                <span className="room-player-pick-tag">{player.disabledReason}</span>
              )}
            </button>
          );
        })}
      </div>
      {fullHint !== null && (
        <p className="room-player-pick-full" role="status">
          {fullHint}
        </p>
      )}
      <footer className="room-player-pick-footer">
        {footerNote !== undefined && <p className="room-player-pick-note">{footerNote}</p>}
        <div className="room-player-pick-actions">
          <Button
            variant="ghost"
            size={actionSize}
            disabled={isSubmitting}
            onClick={onClose}
            data-testid={testIds.cancel}
          >
            {cancelLabel}
          </Button>
          <Button
            size={actionSize}
            loading={isSubmitting}
            disabled={!canConfirm(mode, selection.length)}
            onClick={() => onConfirm(selection)}
            data-testid={testIds.confirm}
          >
            {typeof confirmLabel === 'string' ? confirmLabel : confirmLabel(selection.length)}
          </Button>
        </div>
      </footer>
    </>
  );
  if (presentation === 'dialog') {
    return (
      <CenterDialog
        open
        onClose={isSubmitting ? null : onClose}
        title={
          <span className="room-player-pick-dialog-title">
            {titleMark}
            {title}
          </span>
        }
        subtitle={hint}
        closeButtonLabel={closeLabel}
        testId={testIds.modal}
      >
        <div className="room-player-pick" data-presentation="dialog">
          {content}
        </div>
      </CenterDialog>
    );
  }
  return (
    <BottomSheet title={title} onClose={onClose} testId={testIds.modal}>
      <div className="room-player-pick" data-presentation="sheet">
        <header className="room-player-pick-header">
          <h2 className="room-player-pick-title">
            {titleMark}
            {title}
          </h2>
          {count !== null && (
            <span className="room-player-pick-count" data-testid={testIds.count}>
              {count}
            </span>
          )}
        </header>
        {hint !== undefined && <p className="room-player-pick-hint">{hint}</p>}
        {content}
      </div>
    </BottomSheet>
  );
}
