/**
 * The room menu: every entry that is not something to do in the game right now.
 *
 * `buildRoomMenu` projects the same action models as the action zone and leaves out whatever the
 * zone already holds, so an action stands in exactly one place
 * (docs/room-action-zone-design.md §4.2).
 */

import type { IoniconName } from '@/components/icons/IonIcon';
import { TESTIDS } from '@/testids';

import type {
  RoomAction,
  RoomActionConfirmation,
  RoomActionState,
  RoomHostAction,
} from './RoomAction';
import { hostZoneKeyId, playerZoneKeyId, resolveRoomActionState } from './RoomActionZone';
import type { RoomCapability } from './RoomCapabilities';
import { GUIDE_KEY_ID } from './roomGuideAction';
import type { RoomHostManagementModel } from './RoomHostManagement';
import type { RoomPlayerActionModel } from './RoomPlayerActions';

/** The game's standing entries: its own tools, its guide and manual, and the round's configuration. */
export interface RoomMenuDirectory {
  readonly main: readonly RoomAction[];
  /**
   * 玩法 (`buildGuideAction`): the zone's lookup bar holds it before the round deals, the 手册
   * section after, as its first row.
   */
  readonly guide: RoomAction;
  /** The rest of the manual (攻略, 笔记): always the 手册 section. */
  readonly manual: readonly RoomAction[];
  readonly openConfiguration: (() => void) | null;
}

export interface RoomMenuRow {
  readonly id: string;
  readonly label: string;
  readonly icon: IoniconName;
  readonly tone: 'default' | 'danger';
  readonly state: RoomActionState;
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
  readonly isSubmitting: boolean;
  readonly pendingActionKey: string | null;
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

function toRow(
  id: string,
  action: RoomAction,
  fallbackIcon: IoniconName,
  input: RoomMenuInput,
): RoomMenuRow {
  return {
    id,
    label: action.label,
    icon: action.icon ?? fallbackIcon,
    tone: action.category === 'danger' ? 'danger' : 'default',
    state: resolveRoomActionState(action, input),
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
    tone: 'default',
    state: { kind: 'ready', onPress },
    opensDialog: true,
    confirmation: null,
    testID,
  };
}

function buildRoundRows(input: RoomMenuInput): readonly RoomMenuRow[] {
  const playerActions = [
    ...input.playerActions.actions,
    ...(input.playerActions.group?.actions ?? []),
  ].filter(
    (action) => action.category !== 'danger' && !input.zoneKeyIds.has(playerZoneKeyId(action.key)),
  );
  return [
    ...playerActions.map((action) =>
      toRow(playerZoneKeyId(action.key), action, 'eye-outline', input),
    ),
    ...input.directory.main.map((action) =>
      toRow(`directory:${action.key}`, action, 'create-outline', input),
    ),
    ...(input.directory.openConfiguration === null
      ? []
      : [
          entryRow(
            'room-entry:configuration',
            '本局配置',
            'options-outline',
            input.directory.openConfiguration,
            TESTIDS.roomConfigurationButton,
          ),
        ]),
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
    toRow(hostZoneKeyId(action.key), action, 'construct-outline', input);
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
    .map((action) => toRow(playerZoneKeyId(action.key), action, 'refresh-outline', input));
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
  const groupsBySection: Readonly<Record<RoomMenuSectionId, readonly RoomMenuGroup[]>> = {
    round: singleGroup(buildRoundRows(input)),
    manual: singleGroup([
      ...(input.zoneKeyIds.has(GUIDE_KEY_ID)
        ? []
        : [toRow(GUIDE_KEY_ID, input.directory.guide, 'book-outline', input)]),
      ...input.directory.manual.map((action) =>
        toRow(`manual:${action.key}`, action, 'book-outline', input),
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

/** True when the menu has nothing to show, so the header offers no menu key. */
export function isRoomMenuEmpty(menu: RoomMenuModel): boolean {
  return menu.sections.length === 0;
}
