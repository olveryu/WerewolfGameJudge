/**
 * The room's own standing entries — the game's guide (玩法), the board's strategy (攻略) and the
 * round's configuration (本局配置) — as room actions, and the one table that says where each one
 * stands (docs/room-action-zone-design.md A8).
 *
 * Games declare these through the directory (`RoomMenuDirectory`); the builders below fix each
 * entry's key, label, icon and lookup cell. Each entry names the moment the action zone's lookup
 * bar holds it — the lobby, or the dealt round — and at any other moment it is a row of its menu
 * section. No game decides where an entry stands.
 */

import type { IoniconName } from '@/components/icons/IonIcon';
import { TESTIDS } from '@/testids';

import type { RoomAction } from './RoomAction';
import { configurationSlot, guideSlot, type RoomLookupSlot, strategySlot } from './roomLookupSlot';
import type { RoomMenuDirectory } from './RoomMenu';

const GUIDE_LABEL = '玩法';
const STRATEGY_LABEL = '攻略';
const CONFIGURATION_LABEL = '本局配置';

/** A room entry: always a lookup key, so it always carries its cell and its icon. */
export type RoomDirectoryAction = RoomAction & {
  readonly slot: RoomLookupSlot;
  readonly icon: IoniconName;
};

/** The id the guide carries in the zone and the menu, so it stands in exactly one of them. */
export const GUIDE_KEY_ID = 'manual:guide';

/** The id the board's strategy carries in the zone and the menu. */
export const STRATEGY_KEY_ID = 'manual:strategy';

/** The id the round's configuration carries in the zone and the menu. */
export const CONFIGURATION_KEY_ID = 'room-entry:configuration';

export function buildGuideAction(input: {
  readonly testID: string;
  readonly onPress: () => void;
}): RoomDirectoryAction {
  return {
    key: 'guide',
    label: GUIDE_LABEL,
    category: 'resource',
    icon: 'book-outline',
    testID: input.testID,
    opensDialog: true,
    press: { kind: 'open', onPress: input.onPress },
    slot: guideSlot(GUIDE_LABEL),
  };
}

/** The board's strategy (攻略), for a board that has one. */
export function buildStrategyAction(input: { readonly onPress: () => void }): RoomDirectoryAction {
  return {
    key: 'strategy',
    label: STRATEGY_LABEL,
    category: 'resource',
    icon: 'bulb-outline',
    testID: TESTIDS.roomStrategyButton,
    opensDialog: true,
    press: { kind: 'open', onPress: input.onPress },
    slot: strategySlot(STRATEGY_LABEL),
  };
}

/** The round's configuration, opened by the game's `openConfiguration`. */
function buildConfigurationAction(onPress: () => void): RoomDirectoryAction {
  return {
    key: 'configuration',
    label: CONFIGURATION_LABEL,
    category: 'resource',
    icon: 'options-outline',
    testID: TESTIDS.roomConfigurationButton,
    opensDialog: true,
    press: { kind: 'open', onPress },
    slot: configurationSlot(CONFIGURATION_LABEL),
  };
}

/**
 * Which of the room's own entries the lookup bar holds now: the lobby's (the round has not dealt),
 * the dealt round's (a seat or workspace screen, which has an action zone), or the stage's, none (a stage
 * screen has no action zone, so every entry is a menu row).
 */
export type RoomEntryMoment = 'lobby' | 'round' | 'stage';

/**
 * The seat board's call to the host's start action while the round has not dealt: the label the
 * board's status names and the seats taken so far, which it counts against the board's size.
 */
export interface RoomLobbySeatCall {
  readonly label: string;
  readonly occupiedSeats: number;
}

/**
 * Whether the round has dealt, declared by every game on every render (`RoomShell` `round`). The
 * lobby carries the seat board's call to the start action, or null when the lobby has no numbered
 * seats to fill; a dealt round never has one. The shell reads the moment as is, so no game, phase
 * or content is inferred from another prop.
 */
export type RoomRound =
  | {
      readonly moment: Extract<RoomEntryMoment, 'lobby'>;
      readonly seatCall: RoomLobbySeatCall | null;
    }
  | { readonly moment: Extract<RoomEntryMoment, 'round'>; readonly seatCall: null };

/** The lobby: the round has not dealt. */
export function roomLobby(seatCall: RoomLobbySeatCall | null): RoomRound {
  return { moment: 'lobby', seatCall };
}

/** The dealt round. */
export const ROOM_ROUND_DEALT: RoomRound = { moment: 'round', seatCall: null };

export interface RoomDirectoryEntry {
  readonly id: string;
  readonly action: RoomDirectoryAction;
  /** The menu section that lists the entry whenever the lookup bar does not hold it. */
  readonly menuSection: 'round' | 'manual';
  /** The moment the lookup bar holds the entry instead of the menu. */
  readonly lookupAt: Exclude<RoomEntryMoment, 'stage'>;
}

/**
 * The room's own entries in menu order. The guide and the strategy are the manual a player reads
 * before the round deals; the configuration is a fact of the dealt round.
 */
export function listRoomDirectoryEntries(
  directory: RoomMenuDirectory,
): readonly RoomDirectoryEntry[] {
  const guide: RoomDirectoryEntry = {
    id: GUIDE_KEY_ID,
    action: directory.guide,
    menuSection: 'manual',
    lookupAt: 'lobby',
  };
  const strategy: readonly RoomDirectoryEntry[] =
    directory.strategy === null
      ? []
      : [
          {
            id: STRATEGY_KEY_ID,
            action: directory.strategy,
            menuSection: 'manual',
            lookupAt: 'lobby',
          },
        ];
  const configuration: readonly RoomDirectoryEntry[] =
    directory.openConfiguration === null
      ? []
      : [
          {
            id: CONFIGURATION_KEY_ID,
            action: buildConfigurationAction(directory.openConfiguration),
            menuSection: 'round',
            lookupAt: 'round',
          },
        ];
  return [guide, ...strategy, ...configuration];
}

/** The room's own entries the lookup bar holds at this moment; the menu lists the others. */
export function selectRoomEntryLookups(
  entries: readonly RoomDirectoryEntry[],
  moment: RoomEntryMoment,
): readonly RoomDirectoryEntry[] {
  return entries.filter((entry) => entry.lookupAt === moment);
}
