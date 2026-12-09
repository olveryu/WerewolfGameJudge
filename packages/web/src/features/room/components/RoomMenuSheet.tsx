/**
 * The room menu: one sheet behind the header's 菜单 key for everything that is not a game action
 * (docs/room-action-zone-design.md §4.2). A row closes the sheet, then runs; a row that declares
 * a confirmation asks in a dialog, because nothing of the room stays on screen to ask in.
 *
 * Every safe row is an icon tile in one grid of `MENU_COLUMNS` columns; a section takes as many
 * columns as it has tiles (`menuSectionSpan`), so small sections sit side by side, each under its
 * own heading. The danger section is a stack of full-width danger-outline keys, always last
 * (`buildRoomMenu`) and set apart by its id, never by its position.
 */
import './RoomMenuSheet.css';

import { useId } from 'react';

import { Button } from '@/components/Button';
import { IconMedallion } from '@/components/IconMedallion';
import { IonIcon } from '@/components/icons/IonIcon';
import { useKeyGroupContext } from '@/components/keyGroup';
import { KeyLook } from '@/components/keyPress';
import { PickerSheet } from '@/components/PickerSheet';
import { Pressable } from '@/components/Pressable';
import { SectionHeading } from '@/components/SectionHeading';
import { Spinner } from '@/components/Spinner';
import { confirmAction } from '@/features/room/confirm';
import {
  ACTION_UNAVAILABLE_FALLBACK_REASON,
  type RoomActionState,
} from '@/features/room/model/RoomAction';
import { resolveRoomKeyState } from '@/features/room/model/roomKeyState';
import {
  MENU_COLUMNS,
  menuSectionSpan,
  type RoomMenuModel,
  type RoomMenuRow,
  type RoomMenuSection,
} from '@/features/room/model/RoomMenu';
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

/** The row's state in the room's key group, and the reason a blocked row gives. */
function useMenuRowState(row: RoomMenuRow) {
  const reasonId = useId();
  const state = resolveRoomKeyState(useKeyGroupContext('RoomMenuSheet'), row.press);
  const reason =
    state.kind === 'blocked' ? (state.reason ?? ACTION_UNAVAILABLE_FALLBACK_REASON) : null;
  return { state, reason, reasonId };
}

function rowPopup(row: RoomMenuRow): 'dialog' | undefined {
  return row.opensDialog || row.confirmation !== null ? 'dialog' : undefined;
}

/** A safe row: an icon tile that is itself the target (`Pressable` around the menu's own face). */
function MenuTile({ row, onClose }: { readonly row: RoomMenuRow; readonly onClose: () => void }) {
  const { state, reason, reasonId } = useMenuRowState(row);
  return (
    <li className="room-menu-tile-cell">
      <Pressable
        fullWidth
        pressFeedback="face"
        {...menuRowPress(row, state, onClose)}
        aria-disabled={reason === null ? undefined : true}
        aria-describedby={reason === null ? undefined : reasonId}
        aria-haspopup={rowPopup(row)}
        data-testid={row.testID}
      >
        <span className="room-menu-tile" data-available={reason === null}>
          <IconMedallion tone={reason === null ? 'primary' : 'muted'}>
            {state.kind === 'busy' ? (
              <Spinner size="sm" label="提交中" />
            ) : (
              <IonIcon name={reason === null ? row.icon : 'lock-closed-outline'} />
            )}
          </IconMedallion>
          <span className="room-menu-tile-label">{row.label}</span>
          {reason !== null && (
            <span id={reasonId} className="room-menu-tile-reason">
              {reason}
            </span>
          )}
        </span>
      </Pressable>
    </li>
  );
}

/** A danger row: the shared danger-outline key across the sheet (docs/DESIGN.md「按键」). */
function MenuDangerKey({
  row,
  onClose,
}: {
  readonly row: RoomMenuRow;
  readonly onClose: () => void;
}) {
  const { state, reason, reasonId } = useMenuRowState(row);
  return (
    <li className="room-menu-danger-cell">
      <Button
        variant="danger-outline"
        fullWidth
        {...menuRowPress(row, state, onClose)}
        aria-disabled={reason === null ? undefined : true}
        aria-describedby={reason === null ? undefined : reasonId}
        aria-haspopup={rowPopup(row)}
        data-testid={row.testID}
      >
        {state.kind === 'busy' ? (
          <Spinner size="sm" label="提交中" />
        ) : (
          <IonIcon name={reason === null ? row.icon : 'lock-closed-outline'} />
        )}
        {row.label}
      </Button>
      {reason !== null && (
        <p id={reasonId} className="room-menu-danger-reason">
          {reason}
        </p>
      )}
    </li>
  );
}

function MenuSection({
  section,
  onClose,
}: {
  readonly section: RoomMenuSection;
  readonly onClose: () => void;
}) {
  if (section.id === 'danger') {
    return (
      <section className="room-menu-danger" aria-label="危险操作">
        {section.groups.map((group) => (
          <div key={group.title ?? section.id} className="room-menu-danger-group">
            {group.title !== null && <SectionHeading level={4}>{group.title}</SectionHeading>}
            <ul className="room-menu-danger-keys">
              {group.rows.map((row) => (
                <MenuDangerKey key={row.id} row={row} onClose={onClose} />
              ))}
            </ul>
          </div>
        ))}
      </section>
    );
  }
  return (
    <section
      className="room-menu-section"
      aria-label={section.title ?? undefined}
      style={{ '--menu-span': menuSectionSpan(section) }}
    >
      {section.title !== null && (
        <div className="room-menu-heading">
          <SectionHeading level={3}>{section.title}</SectionHeading>
        </div>
      )}
      {section.groups.map((group) => (
        <div key={group.title ?? section.id} className="room-menu-group">
          {group.title !== null && (
            <div className="room-menu-heading">
              <SectionHeading level={4}>{group.title}</SectionHeading>
            </div>
          )}
          <ul className="room-menu-tiles">
            {group.rows.map((row) => (
              <MenuTile key={row.id} row={row} onClose={onClose} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** The menu's sections, without the sheet around them (the UI gallery draws them in place). */
export function RoomMenuContent({
  menu,
  onClose,
}: {
  readonly menu: RoomMenuModel;
  readonly onClose: () => void;
}) {
  return (
    <div className="room-menu" style={{ '--menu-columns': MENU_COLUMNS }}>
      {menu.sections.map((section) => (
        <MenuSection key={section.id} section={section} onClose={onClose} />
      ))}
    </div>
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
      <RoomMenuContent menu={menu} onClose={onClose} />
    </PickerSheet>
  );
}
