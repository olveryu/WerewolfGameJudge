/**
 * The room menu: one sheet behind the header's 菜单 key for everything that is not a game action
 * (docs/room-action-zone-design.md §4.2). A row closes the sheet, then runs; a row that declares
 * a confirmation asks in a dialog, because nothing of the room stays on screen to ask in.
 *
 * Every safe row is an icon tile in one grid of `MENU_TRACKS` tracks, laid out by the model
 * (`layoutRoomMenu`): small sections share a line, each under its own heading, and a line's tiles
 * share its width, so no cell is left empty. A tile's icon is tinted by its section
 * (docs/DESIGN.md「Room menu」). The danger section is a stack of full-width danger-outline keys,
 * always last (`buildRoomMenu`) and set apart by its id, never by its position.
 */
import './RoomMenuSheet.css';

import { createContext, use, useId, useRef, useState } from 'react';

import { Button } from '@/components/Button';
import type { IconMedallionTone } from '@/components/IconMedallion';
import { IonIcon } from '@/components/icons/IonIcon';
import { IconTile } from '@/components/IconTile';
import { useKeyGroupContext } from '@/components/keyGroup';
import { KeyLook } from '@/components/keyPress';
import { PickerSheet } from '@/components/PickerSheet';
import { NestedHeadings, SectionHeading } from '@/components/SectionHeading';
import { Spinner } from '@/components/Spinner';
import { confirmAction } from '@/features/room/confirm';
import { useScopedConfirm } from '@/features/room/hooks/useScopedConfirm';
import {
  ACTION_UNAVAILABLE_FALLBACK_REASON,
  type RoomActionState,
} from '@/features/room/model/RoomAction';
import type { RoomBotMenu } from '@/features/room/model/RoomBotMenu';
import { resolveRoomKeyState } from '@/features/room/model/roomKeyState';
import {
  layoutRoomMenu,
  MENU_TRACKS,
  type RoomMenuDangerSection,
  type RoomMenuModel,
  type RoomMenuRow,
  type RoomMenuSafeSection,
  type RoomMenuSectionLayout,
  type RoomMenuTile,
} from '@/features/room/model/RoomMenu';
import { TESTIDS } from '@/testids';

import { RoomBotChoices, RoomBotEntry } from './RoomBotMenu';

type AskScoped = ReturnType<typeof useScopedConfirm>;

/** The sheet's own asker: it outlives the closed sheet, so it can take a question back. */
const AskScopedContext = createContext<AskScoped | null>(null);

function useAskScoped(): AskScoped {
  const ask = use(AskScopedContext);
  if (ask === null) throw new Error('[FAIL-FAST] Room menu row outside RoomMenuSheet');
  return ask;
}

function runMenuRow(row: RoomMenuRow, onPress: () => void, askScoped: AskScoped): void {
  if (row.confirmation === null) {
    onPress();
    return;
  }
  const { subject } = row.confirmation;
  const question = {
    label: row.confirmation.title,
    body: row.confirmation.body,
    facts: row.confirmation.facts,
    tone: row.confirmation.tone,
    confirmText: row.confirmation.confirmLabel,
    onConfirm: onPress,
  };
  if (subject === undefined) confirmAction(question);
  else askScoped(row.id, subject, question);
}

/** What a menu row's question is about now; null once the row or its question is gone. */
function menuRowSubject(menu: RoomMenuModel, rowId: string): string | null {
  for (const section of menu.sections) {
    for (const group of section.groups) {
      const row = group.rows.find((candidate) => candidate.id === rowId);
      if (row !== undefined) return row.confirmation?.subject ?? null;
    }
  }
  return null;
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
  askScoped: AskScoped,
): { readonly look: KeyLook | undefined; readonly onClick: () => void } {
  switch (state.kind) {
    case 'ready':
      return {
        look: undefined,
        onClick: () => {
          onClose();
          runMenuRow(row, state.onPress, askScoped);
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

/** A safe row: an icon tile key (the menu's own face is the shared card face). */
function MenuTile({
  tile: { row, span, shape },
  tone,
  onClose,
}: {
  /** The row at its place in the grid (`layoutRoomMenu`): the tracks it spans, its shape. */
  readonly tile: RoomMenuTile;
  readonly tone: IconMedallionTone;
  readonly onClose: () => void;
}) {
  const { state, reason, reasonId } = useMenuRowState(row);
  const askScoped = useAskScoped();
  // A busy tile reads as unavailable, as every busy key does (docs/DESIGN.md「按键」): muted face
  // and icon tint, its spinner in place of the icon at the icon’s size.
  const isAvailable = reason === null && state.kind !== 'busy';
  return (
    <li className="room-menu-tile-cell" style={{ '--tile-span': span }}>
      <IconTile
        {...menuRowPress(row, state, onClose, askScoped)}
        aria-disabled={reason === null ? undefined : true}
        aria-describedby={reason === null ? undefined : reasonId}
        aria-haspopup={rowPopup(row)}
        data-testid={row.testID}
        shape={shape}
        available={isAvailable}
        tone={isAvailable ? tone : 'muted'}
        icon={
          state.kind === 'busy' ? (
            <Spinner inKey />
          ) : (
            <IonIcon name={reason === null ? row.icon : 'lock-closed-outline'} />
          )
        }
        label={row.label}
        // Drawn inside the tile but kept out of its name: the tile is named by its label and
        // described by the reason (`aria-describedby` still reads a hidden node).
        reason={reason === null ? undefined : { text: reason, describes: reasonId }}
      />
    </li>
  );
}

/**
 * A danger row: the shared danger-outline key across the sheet (docs/DESIGN.md「按键」). Busy, it
 * shows the shared `Button` busy look (muted, no spinner), as every `Button` does.
 */
function MenuDangerKey({
  row,
  onClose,
}: {
  readonly row: RoomMenuRow;
  readonly onClose: () => void;
}) {
  const { state, reason, reasonId } = useMenuRowState(row);
  const askScoped = useAskScoped();
  return (
    <li>
      <Button
        variant="danger-outline"
        fullWidth
        {...menuRowPress(row, state, onClose, askScoped)}
        aria-disabled={reason === null ? undefined : true}
        aria-describedby={reason === null ? undefined : reasonId}
        aria-haspopup={rowPopup(row)}
        data-testid={row.testID}
      >
        <IonIcon name={reason === null ? row.icon : 'lock-closed-outline'} />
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

/** The icon tint of each safe section (docs/DESIGN.md「Room menu」: the menu's categories). */
const SECTION_TONE: Readonly<Record<RoomMenuSafeSection['id'], IconMedallionTone>> = {
  round: 'category-round',
  manual: 'primary',
  room: 'primary',
  host: 'category-host',
};

/** A safe section at its place in the grid: its heading, then its groups' tiles. */
function MenuTileSection({
  layout,
  onClose,
}: {
  readonly layout: RoomMenuSectionLayout;
  readonly onClose: () => void;
}) {
  const { section, span, groups } = layout;
  const tone = SECTION_TONE[section.id];
  // An unnamed section: its heading gives the structure, and naming it would make it one more
  // `region` landmark (a last resort). The sheet has no visible title, so its sections open the
  // outline at h2 and their groups follow at h3, drawn at the sub-group tier.
  return (
    <section className="room-menu-section" style={{ '--menu-span': span }}>
      <div className="room-menu-heading">
        <SectionHeading tier="group">{section.title}</SectionHeading>
      </div>
      {groups.map((group, groupIndex) => (
        <div key={group.title ?? `${section.id}-${groupIndex}`} className="room-menu-group">
          {group.title !== null && (
            <div className="room-menu-heading">
              <NestedHeadings>
                <SectionHeading tier="subgroup">{group.title}</SectionHeading>
              </NestedHeadings>
            </div>
          )}
          {/* role="list": Safari drops the list role of a list styled without markers. */}
          <ul className="room-menu-tiles" role="list">
            {group.tiles.map((tile) => (
              <MenuTile key={tile.row.id} tile={tile} tone={tone} onClose={onClose} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** The danger section: full-width danger-outline keys after the grid. */
function MenuDangerSection({
  section,
  onClose,
}: {
  readonly section: RoomMenuDangerSection;
  readonly onClose: () => void;
}) {
  return (
    // A named group, not a landmark: keys of a group without a title still read as the menu's
    // destructive set, not as part of the safe section above them.
    <div className="room-menu-danger" role="group" aria-label="危险操作">
      {section.groups.map((group, groupIndex) => (
        <div key={group.title ?? `danger-${groupIndex}`} className="room-menu-danger-group">
          {/* The danger section has no heading of its own: a group's title opens it at the
              level of the safe sections' headings, not under the last of them. */}
          {group.title !== null && <SectionHeading tier="group">{group.title}</SectionHeading>}
          <ul className="room-menu-danger-keys" role="list">
            {group.rows.map((row) => (
              <MenuDangerKey key={row.id} row={row} onClose={onClose} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** The menu's sections, without the sheet around them. */
function RoomMenuContent({
  menu,
  onClose,
}: {
  readonly menu: RoomMenuModel;
  readonly onClose: () => void;
}) {
  const danger = menu.sections.find(
    (section): section is RoomMenuDangerSection => section.id === 'danger',
  );
  const layouts = layoutRoomMenu(
    menu.sections.filter((section): section is RoomMenuSafeSection => section.id !== 'danger'),
  );
  return (
    <div className="room-menu" style={{ '--menu-tracks': MENU_TRACKS }}>
      {layouts.map((layout) => (
        <MenuTileSection key={layout.section.id} layout={layout} onClose={onClose} />
      ))}
      {danger !== undefined && <MenuDangerSection section={danger} onClose={onClose} />}
    </div>
  );
}

/** The seat picker replaces the menu body, not a second overlay above it. */
export function RoomMenuSheet({
  menu,
  bots = null,
  open,
  onClose,
}: {
  readonly menu: RoomMenuModel;
  readonly bots?: RoomBotMenu | null;
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const askScoped = useScopedConfirm((rowId) => menuRowSubject(menu, rowId));
  const [choosing, setChoosing] = useState(false);
  const returningToEntry = useRef(false);
  if (choosing && (!open || !bots)) setChoosing(false);
  return (
    <AskScopedContext value={askScoped}>
      {choosing && bots ? (
        <PickerSheet
          open={open}
          title="机器人接管"
          onClose={() => {
            returningToEntry.current = true;
            setChoosing(false);
          }}
          header={{ description: null, closeLabel: '返回菜单' }}
          testId={TESTIDS.roomBotPicker}
        >
          <RoomBotChoices bots={bots} onClose={onClose} />
        </PickerSheet>
      ) : (
        <PickerSheet
          open={open}
          title="菜单"
          onClose={onClose}
          testId={TESTIDS.roomMenuSheet}
          body={{ testId: TESTIDS.roomMenuSheetBody }}
        >
          {bots && (
            <RoomBotEntry
              ref={(entry) => {
                if (entry && returningToEntry.current) {
                  returningToEntry.current = false;
                  entry.focus();
                }
              }}
              bots={bots}
              onOpen={() => setChoosing(true)}
            />
          )}
          <RoomMenuContent menu={menu} onClose={onClose} />
        </PickerSheet>
      )}
    </AskScopedContext>
  );
}
