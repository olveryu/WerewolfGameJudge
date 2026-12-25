import './RoomPlayerPickList.css';

import type { KeyboardEvent, ReactNode } from 'react';
import { useState } from 'react';

import { SheetTitle } from '@/components/BottomSheet';
import { DecisionDialog } from '@/components/DecisionDialog';
import { DraftFieldset } from '@/components/DraftFieldset';
import { IonIcon, type IoniconName } from '@/components/icons/IonIcon';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import type { SubmitKey } from '@/components/keyPress';
import { PickerSheet } from '@/components/PickerSheet';
import type { publicSeatPortrait } from '@/features/room/model/RoomBoardStatus';

import { PublicSeatFace } from './PublicSeatFace';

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

export interface RoomPlayerPickOption {
  readonly seat: number;
  readonly label: string;
  readonly portrait?: ReturnType<typeof publicSeatPortrait>;
  readonly displayName?: string;
  readonly tagIllustration?: string;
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

/** What both pick shells take: the seats, eligibility and game copy. */
interface RoomPlayerPickProps {
  readonly open: boolean;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete?: () => void;
  readonly title: string;
  readonly titleIcon?: RoomPlayerPickTitleIcon;
  readonly titleIllustration?: string;
  /** In the decision dialog only, use the compact list layout with full-size touch targets. */
  readonly compactRows?: boolean;
  /** One line under the title saying what to pick. */
  readonly hint?: string;
  readonly mode: RoomPlayerPickMode;
  readonly initialSelection: readonly number[];
  readonly players: readonly RoomPlayerPickOption[];
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  /** Caller content between the hint and the list (for example what the pick awards). */
  readonly intro?: ReactNode;
  /** One line of caller copy above the keys. */
  readonly footerNote?: string;
  /**
   * The confirm key for the picked seats: a room submit key (`commandSubmitKey`). While the room's
   * work runs the rows freeze and the keys read the room's group (busy or held).
   */
  readonly confirmKey: (seats: readonly number[]) => SubmitKey;
  readonly onClose: () => void;
}

interface RoomPlayerPickTestIds {
  readonly modal: string;
  readonly row: (seat: number) => string;
  readonly cancel?: string;
  readonly confirm?: string;
}

/** The selection state of one pick and the list that edits it, shared by both shells. */
function useRoomPlayerPick({
  title,
  mode,
  initialSelection,
  players,
  intro,
  rowTestId,
}: Pick<RoomPlayerPickProps, 'title' | 'mode' | 'initialSelection' | 'players' | 'intro'> & {
  readonly rowTestId: (seat: number) => string;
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
  const isRadio = mode.kind === 'single';
  const enabledSeats = isRadio
    ? players.filter((player) => player.disabledReason === null).map((player) => player.seat)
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
  const list = (
    <>
      {intro}
      {/* The rows are the draft the confirm key sends: frozen while the room's command runs. */}
      <DraftFieldset legend={title} role={isRadio ? 'radiogroup' : undefined}>
        <div className="room-player-pick-list">
          {players.map((player) => {
            const checked = selection.includes(player.seat);
            const mark = (
              <span className="room-player-pick-checkbox" aria-hidden>
                {checked && <InkIcon name="check" />}
              </span>
            );
            return (
              <button
                key={player.seat}
                type="button"
                role={isRadio ? 'radio' : 'checkbox'}
                aria-label={
                  player.displayName === undefined
                    ? undefined
                    : [
                        player.label,
                        player.tag,
                        player.isPreselected ? '预选' : null,
                        player.disabledReason,
                      ]
                        .filter(Boolean)
                        .join(' ')
                }
                aria-checked={checked}
                className="room-player-pick-row"
                data-press
                disabled={player.disabledReason !== null}
                tabIndex={isRadio ? (player.seat === tabStopSeat ? 0 : -1) : undefined}
                data-seat={player.seat}
                data-testid={rowTestId(player.seat)}
                onClick={() => toggle(player.seat)}
                onKeyDown={isRadio ? (event) => onRadioKeyDown(event, player.seat) : undefined}
              >
                {player.portrait && (
                  <span className="room-player-pick-face" aria-hidden>
                    <PublicSeatFace player={player.portrait} />
                  </span>
                )}
                {player.displayName === undefined ? (
                  mark
                ) : (
                  <span className="room-player-pick-number" aria-hidden>
                    {player.seat + 1}
                  </span>
                )}
                <span className="room-player-pick-label">{player.displayName ?? player.label}</span>
                {player.tag !== null && (
                  <span className="room-player-pick-tag">
                    {player.tagIllustration && <InkWash src={player.tagIllustration} />}
                    {player.tag}
                  </span>
                )}
                {player.isPreselected && (
                  <span className="room-player-pick-tag" data-preselected>
                    预选
                  </span>
                )}
                {player.disabledReason !== null && (
                  <span className="room-player-pick-tag">{player.disabledReason}</span>
                )}
                {player.displayName !== undefined && mark}
              </button>
            );
          })}
        </div>
      </DraftFieldset>
      {fullHint !== null && (
        <p className="room-player-pick-full" role="status">
          {fullHint}
        </p>
      )}
    </>
  );
  return { selection, list };
}

function TitleMark({ icon }: { readonly icon: RoomPlayerPickTitleIcon | undefined }) {
  if (icon === undefined) return null;
  return (
    <IonIcon
      name={icon.name}
      className="room-player-pick-title-icon"
      data-tone={icon.tone}
      aria-hidden
    />
  );
}

/**
 * A seat pick during play (a team, a nominee): overlay class 2, a pick sheet with its own title
 * row and the selection count.
 */
export function RoomPlayerPickSheet({
  testIds,
  cancelLabel = '取消',
  ...props
}: RoomPlayerPickProps & {
  readonly testIds: RoomPlayerPickTestIds & { readonly count?: string };
}) {
  const { selection, list } = useRoomPlayerPick({ ...props, rowTestId: testIds.row });
  const count = countLabel(props.mode, selection.length);
  return (
    <PickerSheet
      open={props.open}
      title={props.title}
      onClose={props.onClose}
      onExitComplete={props.onExitComplete}
      // As the decision card below: the room's commands exclude each other, so any of them in
      // flight holds the confirm key, and leaving would drop the outcome the sheet shows.
      heldBy="any"
      testId={testIds.modal}
      confirm={{
        label: props.confirmLabel,
        disabled: !canConfirm(props.mode, selection.length),
        press: { submit: props.confirmKey(selection) },
        secondary: { label: cancelLabel, onClick: props.onClose, testId: testIds.cancel },
        note: props.footerNote,
        testId: testIds.confirm,
      }}
    >
      <div className="room-player-pick" data-shell="sheet">
        <header className="room-player-pick-header">
          <SheetTitle className="room-player-pick-title">
            {props.titleIllustration && <InkWash src={props.titleIllustration} />}
            <TitleMark icon={props.titleIcon} />
            {props.title}
          </SheetTitle>
          {count !== null && (
            <span className="room-player-pick-count" data-testid={testIds.count}>
              {count}
            </span>
          )}
        </header>
        {props.hint !== undefined && <p className="room-player-pick-hint">{props.hint}</p>}
        {list}
      </div>
    </PickerSheet>
  );
}

/**
 * An end-of-game seat pick the room records as a decision (the MVP vote, review access): overlay
 * class 1, the decision card, which owns the heading, the hint line and the optional close key.
 * It has no count line; a caller needing one puts it in the confirm label.
 */
export function RoomPlayerPickDialog({
  testIds,
  cancelLabel = '取消',
  closeLabel,
  ...props
}: RoomPlayerPickProps & {
  readonly testIds: RoomPlayerPickTestIds;
  /** Accessible name of the corner close key; without it the card has none. */
  readonly closeLabel?: string;
}) {
  const { selection, list } = useRoomPlayerPick({ ...props, rowTestId: testIds.row });
  return (
    <DecisionDialog
      logName={`RoomPlayerPickDialog「${props.title}」`}
      density={props.compactRows ? 'compact-list' : 'regular'}
      open={props.open}
      onClose={props.onClose}
      // Leaving mid-submission would drop its outcome: no way out until the room's work settles.
      heldBy="any"
      onExitComplete={props.onExitComplete}
      title={
        <span className="room-player-pick-dialog-title">
          {props.titleIllustration && <InkWash src={props.titleIllustration} />}
          <TitleMark icon={props.titleIcon} />
          {props.title}
        </span>
      }
      subtitle={props.hint}
      closeButtonLabel={closeLabel}
      testId={testIds.modal}
      actions={{
        kind: 'keys',
        keys: {
          kind: 'confirm',
          size: 'md',
          note: props.footerNote,
          dismiss: {
            label: cancelLabel,
            onPress: props.onClose,
            'data-testid': testIds.cancel,
          },
          confirm: {
            label: props.confirmLabel,
            disabled: !canConfirm(props.mode, selection.length),
            submit: props.confirmKey(selection),
            'data-testid': testIds.confirm,
          },
        },
      }}
    >
      <div className="room-player-pick" data-shell="dialog" data-compact={props.compactRows}>
        {list}
      </div>
    </DecisionDialog>
  );
}
