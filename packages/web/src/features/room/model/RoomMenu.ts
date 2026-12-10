/**
 * The room menu: every entry that is not something to do in the game right now.
 *
 * `buildRoomMenu` projects the same action models as the action zone and leaves out whatever the
 * zone already holds, so an action stands in exactly one place
 * (docs/room-action-zone-design.md §4.2).
 */

import type { IoniconName } from '@/components/icons/IonIcon';
import { TESTIDS } from '@/testids';

import {
  type RoomAction,
  type RoomActionCategory,
  type RoomActionConfirmation,
  type RoomHostAction,
  type RoomKeyPress,
} from './RoomAction';
import { hostZoneKeyId, playerZoneKeyId } from './RoomActionZone';
import type { RoomCapability } from './RoomCapabilities';
import {
  listRoomDirectoryEntries,
  type RoomDirectoryAction,
  type RoomDirectoryEntry,
} from './roomDirectoryActions';
import type { RoomHostManagementModel } from './RoomHostManagement';
import type { RoomPlayerActionModel } from './RoomPlayerActions';

/** An entry the menu draws as a tile: a danger action belongs to the game's own action models. */
export type RoomMenuEntryAction = Extract<
  RoomAction,
  { readonly category: Exclude<RoomActionCategory, 'danger'> }
>;

/**
 * The game's standing entries: its own tools, its guide, strategy and manual, and the round's
 * configuration. Where the guide, the strategy and the configuration stand is decided by
 * `listRoomDirectoryEntries`, never by the game.
 */
export interface RoomMenuDirectory {
  readonly main: readonly RoomMenuEntryAction[];
  /** 玩法 (`buildGuideAction`). */
  readonly guide: RoomDirectoryAction;
  /** 攻略 (`buildStrategyAction`) when the board has one; null otherwise. */
  readonly strategy: RoomDirectoryAction | null;
  /** The rest of the manual (笔记 …): always the 手册 section, after the guide and the strategy. */
  readonly manual: readonly RoomMenuEntryAction[];
  /** Opens 本局配置 once the round has one to show; null before (the lobby shows it in place). */
  readonly openConfiguration: (() => void) | null;
}

export interface RoomMenuRow {
  readonly id: string;
  readonly label: string;
  readonly icon: IoniconName;
  /** How the row presses; drawn against the room's key group where it is rendered. */
  readonly press: RoomKeyPress;
  readonly opensDialog: boolean;
  readonly confirmation: RoomActionConfirmation | null;
  readonly testID: string | undefined;
}

export interface RoomMenuGroup {
  /** The host action whose sub-actions these rows are; null for the section's own rows. */
  readonly title: string | null;
  readonly rows: readonly RoomMenuRow[];
}

export type RoomMenuSectionId = 'round' | 'manual' | 'room' | 'host' | 'danger';

/** A section drawn as tiles under its heading: every section but the danger one. */
export interface RoomMenuSafeSection {
  readonly id: Exclude<RoomMenuSectionId, 'danger'>;
  readonly title: string;
  readonly groups: readonly RoomMenuGroup[];
}

/** The danger section: no heading, its rows speak for themselves. */
export interface RoomMenuDangerSection {
  readonly id: 'danger';
  readonly title: null;
  readonly groups: readonly RoomMenuGroup[];
}

export type RoomMenuSection = RoomMenuSafeSection | RoomMenuDangerSection;

export interface RoomMenuModel {
  readonly sections: readonly RoomMenuSection[];
}

export interface RoomMenuInput {
  readonly playerActions: RoomPlayerActionModel;
  readonly hostManagement: RoomHostManagementModel | null;
  readonly directory: RoomMenuDirectory;
  readonly share: RoomCapability;
  /** Ids of the actions the action zone holds (`listRoomZoneKeyIds`). */
  readonly zoneKeyIds: ReadonlySet<string>;
}

const SECTION_TITLES: Readonly<Record<RoomMenuSafeSection['id'], string>> = {
  round: '本局',
  manual: '手册',
  room: '房间',
  host: '主持',
};

function toRow(id: string, action: RoomAction, fallbackIcon: IoniconName): RoomMenuRow {
  return {
    id,
    label: action.label,
    icon: action.icon ?? fallbackIcon,
    press: action.press,
    opensDialog: action.opensDialog ?? false,
    confirmation: action.confirmation ?? null,
    testID: action.testID,
  };
}

function entryRow(
  id: string,
  label: string,
  icon: IoniconName,
  onPress: () => void,
  testID: string,
): RoomMenuRow {
  return {
    id,
    label,
    icon,
    press: { kind: 'open', onPress },
    opensDialog: true,
    confirmation: null,
    testID,
  };
}

/** The room's own entries of a menu section that the lookup bar does not hold now. */
function directoryRows(
  input: RoomMenuInput,
  entries: readonly RoomDirectoryEntry[],
  section: RoomDirectoryEntry['menuSection'],
): readonly RoomMenuRow[] {
  return entries
    .filter((entry) => entry.menuSection === section && !input.zoneKeyIds.has(entry.id))
    .map((entry) => toRow(entry.id, entry.action, entry.action.icon));
}

function buildRoundRows(
  input: RoomMenuInput,
  entries: readonly RoomDirectoryEntry[],
): readonly RoomMenuRow[] {
  const playerActions = [
    ...input.playerActions.actions,
    ...(input.playerActions.group?.actions ?? []),
  ].filter(
    (action) => action.category !== 'danger' && !input.zoneKeyIds.has(playerZoneKeyId(action.key)),
  );
  return [
    ...playerActions.map((action) => toRow(playerZoneKeyId(action.key), action, 'eye-outline')),
    ...input.directory.main.map((action) =>
      toRow(`directory:${action.key}`, action, 'create-outline'),
    ),
    ...directoryRows(input, entries, 'round'),
  ];
}

/** Host actions outside the zone, with a grouping action replaced by the actions it opens. */
function buildHostGroups(
  input: RoomMenuInput,
  keep: (action: RoomHostAction) => boolean,
): readonly RoomMenuGroup[] {
  const model = input.hostManagement;
  if (model === null) return [];
  const group = model.group;
  const groupedKeys = new Set(group?.actionKeys ?? []);
  const isListed = (action: RoomHostAction) =>
    keep(action) && !input.zoneKeyIds.has(hostZoneKeyId(action.key));
  const toHostRow = (action: RoomHostAction) =>
    toRow(hostZoneKeyId(action.key), action, 'construct-outline');
  const own = model.actions.filter(
    (action) => isListed(action) && !groupedKeys.has(action.key) && action.key !== group?.actionKey,
  );
  const entry = model.actions.find((action) => action.key === group?.actionKey);
  const grouped = model.actions.filter((action) => isListed(action) && groupedKeys.has(action.key));
  return [
    ...(own.length === 0 ? [] : [{ title: null, rows: own.map(toHostRow) }]),
    ...(entry === undefined || grouped.length === 0
      ? []
      : [{ title: entry.label, rows: grouped.map(toHostRow) }]),
  ];
}

function buildDangerGroups(input: RoomMenuInput): readonly RoomMenuGroup[] {
  const playerRows = input.playerActions.actions
    .filter(
      (action) =>
        action.category === 'danger' && !input.zoneKeyIds.has(playerZoneKeyId(action.key)),
    )
    .map((action) => toRow(playerZoneKeyId(action.key), action, 'refresh-outline'));
  return [
    ...(playerRows.length === 0 ? [] : [{ title: null, rows: playerRows }]),
    ...buildHostGroups(input, (action) => action.category === 'danger'),
  ];
}

function singleGroup(rows: readonly RoomMenuRow[]): readonly RoomMenuGroup[] {
  return rows.length === 0 ? [] : [{ title: null, rows }];
}

/** Projects the room's action models into the menu; sections without rows are left out. */
export function buildRoomMenu(input: RoomMenuInput): RoomMenuModel {
  const share = input.share;
  const entries = listRoomDirectoryEntries(input.directory);
  const groupsBySection: Readonly<Record<RoomMenuSectionId, readonly RoomMenuGroup[]>> = {
    round: singleGroup(buildRoundRows(input, entries)),
    manual: singleGroup([
      ...directoryRows(input, entries, 'manual'),
      ...input.directory.manual.map((action) =>
        toRow(`manual:${action.key}`, action, 'book-outline'),
      ),
    ]),
    room: singleGroup(
      share.isAllowed
        ? [
            entryRow(
              'room-entry:share',
              '分享房间',
              'share-outline',
              share.execute,
              TESTIDS.roomShareButton,
            ),
          ]
        : [],
    ),
    host: buildHostGroups(input, (action) => action.category !== 'danger'),
    danger: buildDangerGroups(input),
  };
  const safeOrder: readonly RoomMenuSafeSection['id'][] = ['round', 'manual', 'room', 'host'];
  const safe = safeOrder.flatMap((id): RoomMenuSafeSection[] =>
    groupsBySection[id].length === 0
      ? []
      : [{ id, title: SECTION_TITLES[id], groups: groupsBySection[id] }],
  );
  const danger: RoomMenuDangerSection[] =
    groupsBySection.danger.length === 0
      ? []
      : [{ id: 'danger', title: null, groups: groupsBySection.danger }];
  return { sections: [...safe, ...danger] };
}

/**
 * The tracks of the menu's grid: the least number that one, two and three tiles share evenly, so
 * every line is filled whatever its tile count.
 */
export const MENU_TRACKS = 6;

/** One safe row placed in the menu's grid: the tracks its tile spans. */
export interface RoomMenuTile {
  readonly row: RoomMenuRow;
  readonly span: number;
  /**
   * A tile alone on its line lays its icon beside its label (`inline`), a list row's height;
   * tiles sharing a line stack the icon over the label (`stacked`).
   */
  readonly shape: 'stacked' | 'inline';
}

/** A group of a safe section with its tiles placed. */
export interface RoomMenuTileGroup {
  /** The sub-group's heading; null for the section's own tiles. */
  readonly title: string | null;
  readonly tiles: readonly RoomMenuTile[];
}

/** Where one safe section sits in the menu's grid (`layoutRoomMenu`). */
export interface RoomMenuSectionLayout {
  readonly section: RoomMenuSafeSection;
  /** The grid tracks the section spans, of `MENU_TRACKS`. */
  readonly span: number;
  /** The section's groups in order, each with its tiles placed. */
  readonly groups: readonly RoomMenuTileGroup[];
}

/**
 * The longest label (in `labelUnits`) a tile keeps on one line when a line holds that many tiles,
 * most tiles first, at the 390px phone sheet (docs/DESIGN.md) and the default body size: the
 * sheet's 1px borders and its body's 24px insets leave 340px, a line's tiles share it less the 8px
 * gaps, and a tile's label box is that less its 4px padding and 1px border each side: 98px
 * (6 units) for three tiles, 156px (9) for two. Derived from the tokens and pinned by
 * `RoomMenu.test.ts`; a line holds no more tiles than its longest label allows, so at the default
 * text size no label breaks. A larger text size can still break a label across lines inside its
 * tile (CJK text breaks between any two characters).
 */
export const LABEL_UNITS_FOR_TILES: readonly (readonly [tiles: number, units: number])[] = [
  [3, 6],
  [2, 9],
];

/** The most tiles one line of the menu holds, at every width the sheet takes. */
export const MENU_TILES_PER_LINE = Math.max(...LABEL_UNITS_FOR_TILES.map(([tiles]) => tiles));

/** A label's width in body-size ems: a CJK character is one, any other character half. */
export function labelUnits(label: string): number {
  return [...label].reduce((total, char) => total + (char.charCodeAt(0) > 0xff ? 1 : 0.5), 0);
}

/** The most tiles one line holds with these rows on it (`LABEL_UNITS_FOR_TILES`); one at least. */
function lineCapacity(rows: readonly RoomMenuRow[]): number {
  const longest = Math.max(...rows.map((row) => labelUnits(row.label)));
  return LABEL_UNITS_FOR_TILES.find(([, units]) => longest <= units)?.[0] ?? 1;
}

/** The rows of one line placed: they share its width evenly, a lone row lying inline. */
function placeLine(rows: readonly RoomMenuRow[]): RoomMenuTile[] {
  const count = rows.length;
  if (count < 1 || count > MENU_TILES_PER_LINE) {
    throw new Error(`[FAIL-FAST] layoutRoomMenu: a line cannot hold ${count} tiles`);
  }
  const shape = count === 1 ? 'inline' : 'stacked';
  return rows.map((row) => ({ row, span: MENU_TRACKS / count, shape }));
}

/** A group's rows on lines of their own, each line as full as its labels allow. */
function placeOnOwnLines(group: RoomMenuGroup): RoomMenuTileGroup {
  const tiles: RoomMenuTile[] = [];
  let line: RoomMenuRow[] = [];
  const closeLine = () => {
    tiles.push(...placeLine(line));
    line = [];
  };
  for (const row of group.rows) {
    if (line.length > 0 && line.length + 1 > lineCapacity([...line, row])) closeLine();
    line.push(row);
  }
  if (line.length > 0) closeLine();
  return { title: group.title, tiles };
}

/**
 * Lays the safe sections out in menu order with no empty cell. A line holds at most
 * `MENU_TILES_PER_LINE` tiles, fewer when a label needs the width (`lineCapacity`). Small sections
 * (one untitled group that fits one line) share a line, each under its own heading, while the
 * line has room; a line's tiles share its width evenly, so tiles on one line are always one size.
 * A section with a titled sub-group, several groups or more tiles than a line holds starts its
 * own lines. The danger section is not a tile section (by its type): `RoomMenuSheet` draws it as
 * full-width keys after the grid.
 */
export function layoutRoomMenu(
  sections: readonly RoomMenuSafeSection[],
): readonly RoomMenuSectionLayout[] {
  const layouts: RoomMenuSectionLayout[] = [];
  let line: { readonly section: RoomMenuSafeSection; readonly group: RoomMenuGroup }[] = [];
  const lineRows = () => line.flatMap((entry) => entry.group.rows);
  const closeLine = () => {
    if (line.length === 0) return;
    const placed = placeLine(lineRows());
    let start = 0;
    for (const { section, group } of line) {
      const tiles = placed.slice(start, start + group.rows.length);
      start += group.rows.length;
      layouts.push({
        section,
        span: tiles.reduce((total, tile) => total + tile.span, 0),
        groups: [{ title: null, tiles }],
      });
    }
    line = [];
  };
  for (const section of sections) {
    const { id, groups } = section;
    const [group, ...rest] = groups;
    if (group === undefined) {
      throw new Error(`[FAIL-FAST] layoutRoomMenu: section ${id} has no group`);
    }
    if (rest.length > 0 || group.title !== null || group.rows.length > lineCapacity(group.rows)) {
      closeLine();
      layouts.push({ section, span: MENU_TRACKS, groups: groups.map(placeOnOwnLines) });
      continue;
    }
    const joined = [...lineRows(), ...group.rows];
    if (joined.length > lineCapacity(joined)) closeLine();
    line.push({ section, group });
  }
  closeLine();
  return layouts;
}

/** True when the menu has nothing to show, so the header offers no menu key. */
export function isRoomMenuEmpty(menu: RoomMenuModel): boolean {
  return menu.sections.length === 0;
}
