/**
 * The room menu: one sheet behind the header's 菜单 key for everything that is not a game action
 * (docs/room-action-zone-design.md §4.2). A row closes the sheet, then runs; a row that declares
 * a confirmation asks in a dialog, because nothing of the room stays on screen to ask in.
 */
import './RoomMenuSheet.css';

import { useId } from 'react';

import { IonIcon } from '@/components/icons/IonIcon';
import { useKeyGroupContext } from '@/components/keyGroup';
import { KeyLook } from '@/components/keyPress';
import { PickerSheet } from '@/components/PickerSheet';
import { Pressable } from '@/components/Pressable';
import { Spinner } from '@/components/Spinner';
import { confirmAction } from '@/features/room/confirm';
import {
  ACTION_UNAVAILABLE_FALLBACK_REASON,
  type RoomActionState,
} from '@/features/room/model/RoomAction';
import { resolveRoomKeyState } from '@/features/room/model/roomKeyState';
import type { RoomMenuModel, RoomMenuRow } from '@/features/room/model/RoomMenu';
import { TESTIDS } from '@/testids';

function runMenuRow(row: RoomMenuRow, onPress: () => void): void {
  if (row.confirmation === null) {
    onPress();
    return;
  }
  confirmAction({
    label: row.confirmation.title,
    body: row.confirmation.body,
    tone: row.confirmation.tone,
    confirmText: row.confirmation.confirmLabel,
    onConfirm: onPress,
  });
}

/**
 * The row as a key of the room's group: its state is read from the room's key group
 * (`resolveRoomKeyState`, `RoomShell`'s provider). Busy while its own command runs (focus kept,
 * presses swallowed). A blocked row (another command in flight, or a game rule) stays focusable
 * with `aria-disabled` and its reason, like a zone key, so keyboard and screen-reader players reach
 * the reason; pressing it is a real press of an unavailable row and does nothing.
 */
function menuRowPress(
  row: RoomMenuRow,
  state: RoomActionState,
  onClose: () => void,
): { readonly look: KeyLook | undefined; readonly onClick: () => void } {
  switch (state.kind) {
    case 'ready':
      return {
        look: undefined,
        onClick: () => {
          onClose();
          runMenuRow(row, state.onPress);
        },
      };
    case 'busy':
      return { look: KeyLook.busy, onClick: () => undefined };
    case 'blocked':
      return { look: undefined, onClick: () => undefined };
  }
}

function MenuRow({ row, onClose }: { readonly row: RoomMenuRow; readonly onClose: () => void }) {
  const reasonId = useId();
  const state = resolveRoomKeyState(useKeyGroupContext('RoomMenuSheet'), row.press);
  const reason =
    state.kind === 'blocked' ? (state.reason ?? ACTION_UNAVAILABLE_FALLBACK_REASON) : null;
  const isBusy = state.kind === 'busy';
  return (
    <li className="room-menu-row">
      <Pressable
        fullWidth
        {...menuRowPress(row, state, onClose)}
        aria-disabled={reason === null ? undefined : true}
        aria-describedby={reason === null ? undefined : reasonId}
        aria-haspopup={row.opensDialog || row.confirmation !== null ? 'dialog' : undefined}
        data-testid={row.testID}
      >
        <span className="room-menu-row-face" data-tone={row.tone} data-available={reason === null}>
          {isBusy ? (
            <Spinner size="sm" label="提交中" />
          ) : (
            <IonIcon name={reason === null ? row.icon : 'lock-closed-outline'} />
          )}
          <span className="room-menu-row-text">
            <span className="room-menu-row-label">{row.label}</span>
            {reason !== null && (
              <span id={reasonId} className="room-menu-row-reason">
                {reason}
              </span>
            )}
          </span>
        </span>
      </Pressable>
    </li>
  );
}

/** Renders the projected menu as one flat sheet of sections; there is no second level. */
export function RoomMenuSheet({
  menu,
  open,
  onClose,
}: {
  readonly menu: RoomMenuModel;
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  return (
    <PickerSheet open={open} title="菜单" onClose={onClose} testId={TESTIDS.roomMenuSheet}>
      <div className="room-menu">
        {menu.sections.map((section) => (
          <section
            key={section.id}
            className="room-menu-section"
            aria-label={section.title ?? '危险操作'}
          >
            {section.title !== null && <h3 className="room-menu-heading">{section.title}</h3>}
            {section.groups.map((group) => (
              <div key={group.title ?? section.id} className="room-menu-group">
                {group.title !== null && <h4 className="room-menu-subheading">{group.title}</h4>}
                <ul className="room-menu-rows">
                  {group.rows.map((row) => (
                    <MenuRow key={row.id} row={row} onClose={onClose} />
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ))}
      </div>
    </PickerSheet>
  );
}
