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

/**
 * The game's standing entries: its own tools, its guide, strategy and manual, and the round's
 * configuration. Where the guide, the strategy and the configuration stand is decided by
 * `listRoomDirectoryEntries`, never by the game.
 */
export interface RoomMenuDirectory {
  readonly main: readonly RoomAction[];
  /** 玩法 (`buildGuideAction`). */
  readonly guide: RoomDirectoryAction;
  /** 攻略 (`buildStrategyAction`) when the board has one; null otherwise. */
  readonly strategy: RoomDirectoryAction | null;
  /** The rest of the manual (笔记 …): always the 手册 section, after the guide and the strategy. */
  readonly manual: readonly RoomAction[];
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

export interface RoomMenuSection {
  readonly id: RoomMenuSectionId;
  /** The danger section has no heading: its rows speak for themselves. */
  readonly title: string | null;
  readonly groups: readonly RoomMenuGroup[];
}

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

const SECTION_TITLES: Readonly<Record<RoomMenuSectionId, string | null>> = {
  round: '本局',
  manual: '手册',
  room: '房间',
  host: '主持',
  danger: null,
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
  const order: readonly RoomMenuSectionId[] = ['round', 'manual', 'room', 'host', 'danger'];
  return {
    sections: order.flatMap((id) =>
      groupsBySection[id].length === 0
        ? []
        : [{ id, title: SECTION_TITLES[id], groups: groupsBySection[id] }],
    ),
  };
}

/** The menu's tile grid: three tiles to a row at every width the sheet takes. */
export const MENU_COLUMNS = 3;

/**
 * How many grid columns a safe section takes: as many as it has tiles, so a one- or two-tile
 * section leaves room for the next small section beside it under its own heading. A section of
 * more tiles than a row holds, or with a titled sub-group, takes the whole row. The danger section
 * is never a tile section (`RoomMenuSheet` draws it as full-width keys).
 */
export function menuSectionSpan(section: RoomMenuSection): number {
  if (section.id === 'danger') {
    throw new Error('[FAIL-FAST] menuSectionSpan: the danger section is not a tile section');
  }
  const [group, ...rest] = section.groups;
  if (group === undefined) {
    throw new Error(`[FAIL-FAST] menuSectionSpan: section ${section.id} has no group`);
  }
  if (rest.length > 0 || group.title !== null) return MENU_COLUMNS;
  return Math.min(group.rows.length, MENU_COLUMNS);
}

/** True when the menu has nothing to show, so the header offers no menu key. */
export function isRoomMenuEmpty(menu: RoomMenuModel): boolean {
  return menu.sections.length === 0;
}
