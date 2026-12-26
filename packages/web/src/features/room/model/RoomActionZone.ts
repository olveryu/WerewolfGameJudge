/**
 * The action zone: the one docked area that holds what the viewer can do in the game right now.
 *
 * `buildRoomActionZone` projects the room's action models into it without depending on React
 * (docs/room-action-zone-design.md §4.3). The rule reads only declared fields, never a game or a
 * role. The zone has two tiers: above, this step — every pending action and every game action of
 * the current phase, then the host's current task; below, the lookup bar — the keys that declare a
 * lookup slot (the viewer's identity card, the round's settled record, the review, and before the
 * round deals the game's guide), unless the game waits on one of them now. Everything else belongs
 * to the menu.
 */

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { StepRecognition, StepVerdict } from '@game-judge/game-engine/platform/steps';

import type { ActionDrawing } from '@/components/ActionArt';
import type { IoniconName } from '@/components/icons/IonIcon';
import type { KeySpec } from '@/components/keyPress';
import type { RolePortraitImage } from '@/components/RolePortrait';

import { resolveHostTaskView, type RoomHostTaskView } from './resolveHostTaskView';
import {
  type RoomAction,
  type RoomActionConfirmation,
  type RoomHostAction,
  type RoomKeyPress,
  type RoomPlayerAction,
  type RoomPlayerStanding,
} from './RoomAction';
import type { RoomDirectoryEntry } from './roomDirectoryActions';
import type { RoomHostManagementModel } from './RoomHostManagement';
import { roomInvariantError, type RoomInvariantScope } from './roomInvariant';
import {
  LOOKUP_BAR_MAX_CELLS,
  lookupAccessibleName,
  type RoomLookupSlot,
  type RoomLookupSlotKind,
} from './roomLookupSlot';
import type { RoomPlayerActionModel } from './RoomPlayerActions';

/**
 * How a key is drawn: the one thing to do now, an important move that is not the thing to do now
 * (`tonal`), what else may be done, and the entry to a step that cannot be undone (asked again in
 * place before it runs).
 */
export type RoomZoneKeyRole = 'primary' | 'tonal' | 'secondary' | 'danger-entry';

/** What every pressable key of the zone carries, in either tier. */
export interface RoomZonePressable {
  readonly drawing?: ActionDrawing;
  /** Unique in the room: the owner and the action key. Shared with the menu to place an action once. */
  readonly id: string;
  readonly label: string;
  /** How the key presses; drawn against the room's key group where it is rendered. */
  readonly press: RoomKeyPress;
  readonly opensDialog: boolean;
  readonly confirmation: RoomActionConfirmation | null;
  readonly testID: string | undefined;
}

export interface RoomZoneKey extends RoomZonePressable {
  readonly role: RoomZoneKeyRole;
}

/** A key of the lookup bar: drawn the same for every slot, placed by its slot. */
export interface RoomZoneLookupKey extends RoomZonePressable {
  readonly slot: RoomLookupSlotKind;
  readonly icon: IoniconName;
  /** The cell's name when it says more than its label (查看词卡（12号）, `lookupAccessibleName`). */
  readonly accessibleLabel: string | null;
}

interface ActionIllustration {
  readonly drawing: ActionDrawing;
  readonly uncertainPair?: boolean;
}

interface ActionGuidance {
  readonly seatInstruction?: string;
  readonly detail?: string;
  readonly subject?: {
    readonly seat: number;
    readonly label: string;
    readonly reason?: string;
    readonly drawing?: ActionDrawing;
  };
}

export interface RoomZoneSection {
  readonly guidance?: ActionGuidance;
  readonly illustration?: ActionIllustration;
  readonly owner: 'player' | 'host';
  /** The step or group the keys belong to; null when the keys name themselves. */
  readonly title: string | null;
  /** The role the viewer's step is shown as; null for the host's task and outside a step. */
  readonly portrait: RolePortraitImage | null;
  /** The host task's message; a player's guidance stays in the status bar. */
  readonly message: string | null;
  readonly note: string | null;
  readonly keys: readonly RoomZoneKey[];
}

/** The viewer's current step as the zone heads it: its title and the role it is shown as. */
export interface RoomStepHeading {
  readonly guidance?: ActionGuidance;
  readonly illustration?: ActionIllustration;
  readonly title: string;
  /** Null when the viewer is not this step's actor, or the step is not a role's (a day power). */
  readonly portrait: RolePortraitImage | null;
}

/**
 * An interaction in progress. It replaces this step's tier until it ends; the lookup bar stays.
 * `portrait` is the role whose step asks it; null when the interaction is not a role's night step
 * (a room key's confirmation, a day power, an endgame choice).
 */
export type RoomZoneInteraction = { readonly illustration?: ActionIllustration } & (
  | {
      readonly kind: 'confirm';
      /** Local only. Never send this identifier to diagnostics. */
      readonly openingKey?: string;
      readonly ownerCommand?: string;
      /** Opens already available private content. Its acknowledgement still requires the link. */
      readonly localView?: true;
      readonly onCheckpoint?: (stage: 'confirm' | 'guarded' | 'armed') => void;
      readonly portrait: RolePortraitImage | null;
      /** The step the question belongs to; null when the question stands alone. */
      readonly context: string | null;
      readonly title: string;
      readonly body: string | null;
      readonly scene?: RoomActionConfirmation['scene'];
      readonly facts?: RoomActionConfirmation['facts'];
      readonly tone: 'default' | 'danger';
      readonly confirmLabel: string;
      /**
       * The answering key: a submit key of whoever owns its work (a room command through
       * `commandSubmitKey`, or a page's group), read from that group where it is drawn, or an
       * open key. Cancel is an open key: it closes the question and starts no work.
       */
      readonly confirmKey: KeySpec;
      readonly onCancel: () => void;
    }
  | {
      readonly kind: 'notice';
      readonly portrait: RolePortraitImage | null;
      /** A step's result being announced, rather than information to read. */
      readonly isResult: boolean;
      readonly title: string;
      readonly text: string;
      readonly recognition?: StepRecognition;
      readonly abilityAvailable?: boolean;
      readonly verdict?: StepVerdict;
      /** 「知道了」, bound like `confirmKey`. */
      readonly acknowledgeKey: KeySpec;
    }
  | {
      readonly kind: 'selecting';
      readonly seatInstruction?: string;
      readonly portrait: RolePortraitImage | null;
      readonly context: string | null;
      readonly title: string;
      readonly confirmLabel: string;
      readonly canConfirm: boolean;
      readonly onConfirm: () => void;
      /** Null when the selection cannot be left (the step's only action). */
      readonly onCancel: (() => void) | null;
    }
);

export type RoomActionZoneModel =
  | { readonly kind: 'absent' }
  | {
      readonly kind: 'interaction';
      readonly interaction: RoomZoneInteraction;
      readonly lookups: readonly RoomZoneLookupKey[];
    }
  | {
      readonly kind: 'choices';
      /** This step's tier; empty when only the lookup bar has something to show. */
      readonly sections: readonly RoomZoneSection[];
      /** Shown while seats take the tap directly, e.g. 「点座位查验」. */
      readonly seatHint: string | null;
      readonly lookups: readonly RoomZoneLookupKey[];
    };

export interface RoomActionZoneInput {
  /** The room's game: with `phase` and `stepId`, the scope a broken invariant reports under. */
  readonly gameType: GameType;
  readonly phase: string;
  /** The game's step inside its phase, verbatim (`RoomShellModel.step`). */
  readonly stepId: string | null;
  /** Narration plays: nothing can be acted on, and nothing is looked up (A12). */
  readonly isHidden: boolean;
  readonly playerActions: RoomPlayerActionModel;
  readonly hostManagement: RoomHostManagementModel | null;
  readonly interaction: RoomZoneInteraction | null;
  /** The viewer's current step: the title when the actions are not grouped, and its portrait. */
  readonly step: RoomStepHeading | null;
  readonly seatHint: string | null;
  /**
   * The room's own entries the lookup bar holds at this moment (`selectRoomEntryLookups`): the
   * guide and the strategy before the round deals, the configuration once it has dealt.
   */
  readonly roomLookups: readonly RoomDirectoryEntry[];
}

/** The id a player action carries in the zone and the menu. */
export function playerZoneKeyId(actionKey: string): string {
  return `player:${actionKey}`;
}

/** The id a host action carries in the zone and the menu. */
export function hostZoneKeyId(actionKey: string): string {
  return `host:${actionKey}`;
}

// =============================================================================
// Rows: the one arrangement of every row of keys in the zone
// =============================================================================

/** Left to right in a row: the entry to an irreversible step is the lightest (用户 2026-12-05 12:28). */
const ROW_WEIGHT = {
  'danger-entry': 0,
  secondary: 1,
  tonal: 2,
  primary: 3,
} as const satisfies Record<RoomZoneKeyRole, number>;

/** The lookup bar's fixed order; a missing slot takes no cell. */
const SLOT_ORDER = {
  identity: 0,
  record: 1,
  review: 2,
  configuration: 3,
  guide: 4,
  strategy: 5,
} as const satisfies Record<RoomLookupSlotKind, number>;

export type RoomZoneRowLayout<T> =
  | { readonly kind: 'step'; readonly roleOf: (item: T) => RoomZoneKeyRole }
  | { readonly kind: 'lookup'; readonly slotOf: (item: T) => RoomLookupSlotKind };

/**
 * Arranges a set of keys into rows (docs/room-action-zone-design.md §4.3, 排法). This step's
 * keys sort light to heavy (declaration order within a weight): one key fills its row, two share one
 * row in equal halves, three or more put the filled key alone on its own row and pair the rest, the
 * last one alone filling its row. An interaction's answer row is the same two keys: cancel, then
 * confirm. The lookup bar sorts by slot and stands in one row of equal cells.
 */
export function arrangeZoneRows<T>(
  items: readonly T[],
  layout: RoomZoneRowLayout<T>,
): readonly (readonly T[])[] {
  const rank = (item: T) =>
    layout.kind === 'step' ? ROW_WEIGHT[layout.roleOf(item)] : SLOT_ORDER[layout.slotOf(item)];
  const ordered = items.toSorted((a, b) => rank(a) - rank(b));
  if (ordered.length === 0) return [];
  if (layout.kind === 'lookup' || ordered.length <= 2) return [ordered];
  const primary = ordered.filter((item) => layout.roleOf(item) === 'primary');
  const rest = ordered.filter((item) => layout.roleOf(item) !== 'primary');
  const pairs: (readonly T[])[] = [];
  for (let index = 0; index < rest.length; index += 2) pairs.push(rest.slice(index, index + 2));
  return primary.length === 0 ? pairs : [primary, ...pairs];
}

// =============================================================================
// Projection
// =============================================================================

function toZoneKey(id: string, action: RoomAction, role: RoomZoneKeyRole): RoomZoneKey {
  return {
    id,
    drawing: action.drawing,
    label: action.label,
    role: action.category === 'danger' ? 'danger-entry' : role,
    press: action.press,
    opensDialog: action.opensDialog ?? false,
    confirmation: action.confirmation ?? null,
    testID: action.testID,
  };
}

function zoneScope(input: RoomActionZoneInput): RoomInvariantScope {
  return { gameType: input.gameType, phase: input.phase, step: input.stepId };
}

function assertPlayerGroup(input: RoomActionZoneInput): void {
  const { group, actions } = input.playerActions;
  if (group === null) return;
  const groupKeys = group.actions.map((action) => action.key);
  if (group.key.trim() === '') {
    throw roomInvariantError(
      'Player group has an empty key',
      zoneScope(input),
      'player-group-empty-key',
      groupKeys,
    );
  }
  if (group.actions.length < 2) {
    throw roomInvariantError(
      'Player group has fewer than two actions',
      zoneScope(input),
      'player-group-too-few',
      [group.key, ...groupKeys],
    );
  }
  if (actions.some((action) => action.key === group.key)) {
    throw roomInvariantError(
      'Player group reuses a player action key',
      zoneScope(input),
      'player-group-key-collision',
      [group.key],
    );
  }
  // A group is one step's choices; a lookup stands in the lookup bar, never among them.
  const lookups = group.actions.filter((action) => action.slot !== undefined);
  if (lookups.length > 0) {
    throw roomInvariantError(
      'Player group holds a lookup action',
      zoneScope(input),
      'player-group-lookup',
      lookups.map((action) => action.key),
    );
  }
}

/**
 * A player key's weight is what its action declares, looked up, never counted: the awaited action
 * is the zone's filled key; declining and the always-pressable stand beside it.
 */
const ROLE_OF_STANDING = {
  awaited: 'primary',
  emphasized: 'tonal',
  decline: 'secondary',
  available: 'secondary',
} as const satisfies Record<RoomPlayerStanding, RoomZoneKeyRole>;

/** Whether a player action stands in the zone, and how; null sends it to the menu. */
function resolvePlayerKeyRole(action: RoomPlayerAction): RoomZoneKeyRole | null {
  if (action.standing !== 'awaited' && action.category !== 'player') return null;
  return ROLE_OF_STANDING[action.standing];
}

/** A lookup stands in the lookup bar unless the game waits on it now (看身份阶段的「查看身份」). */
function isPlayerLookup(action: RoomPlayerAction): boolean {
  return action.slot !== undefined && action.standing !== 'awaited';
}

function buildPlayerSection(input: RoomActionZoneInput): RoomZoneSection | null {
  assertPlayerGroup(input);
  const { actions, group } = input.playerActions;
  const keys = actions.flatMap((action) => {
    if (isPlayerLookup(action)) return [];
    const role = resolvePlayerKeyRole(action);
    return role === null ? [] : [toZoneKey(playerZoneKeyId(action.key), action, role)];
  });
  const groupKeys =
    group === null
      ? []
      : group.actions.map((action) =>
          toZoneKey(playerZoneKeyId(action.key), action, ROLE_OF_STANDING[action.standing]),
        );
  const allKeys = [...groupKeys, ...keys];
  if (allKeys.length === 0 && input.seatHint === null) return null;
  return {
    owner: 'player',
    title: group?.label ?? (input.step === null ? null : input.step.title),
    illustration: input.step?.illustration,
    guidance: input.step?.guidance,
    portrait: input.step === null ? null : input.step.portrait,
    message: null,
    note: null,
    keys: allKeys,
  };
}

/**
 * A task action that opens a group stands for the group's actions: the zone has no sub-level. Its
 * first action takes the task action's weight (the night's deaths, which must be read); the rest
 * are reading material beside it (用户 2026-12-04).
 */
function expandHostGroup(
  model: RoomHostManagementModel,
  entry: HostZoneEntry,
  scope: RoomInvariantScope,
): readonly HostZoneEntry[] {
  const group = model.group;
  if (group === undefined || group.actionKey !== entry.action.key) return [entry];
  return group.actionKeys.map((key, index) => {
    const child = model.actions.find((candidate) => candidate.key === key);
    if (child === undefined) {
      throw roomInvariantError(
        'Host group references a missing action',
        scope,
        'host-group-missing-action',
        [group.actionKey, key],
      );
    }
    return { action: child, role: index === 0 ? entry.role : 'secondary' };
  });
}

interface HostZoneEntry {
  readonly action: RoomHostAction;
  readonly role: RoomZoneKeyRole;
}

/**
 * The host's keys: each move of the task by its own standing, through the same table as a
 * player's; the outstanding keys and a message's escape are secondary.
 */
function listHostTaskActions(
  model: RoomHostManagementModel,
  task: RoomHostTaskView | null,
  scope: RoomInvariantScope,
): readonly HostZoneEntry[] {
  const body = task?.body;
  const taskEntries: readonly HostZoneEntry[] =
    body === undefined
      ? []
      : body.kind === 'moves'
        ? body.moves.map(({ action, standing }) => ({ action, role: ROLE_OF_STANDING[standing] }))
        : body.escape === null
          ? []
          : [{ action: body.escape, role: 'secondary' }];
  const pendingKeys = model.pendingActionKeys ?? [];
  const pending = pendingKeys.flatMap((key) =>
    model.actions
      .filter((action) => action.key === key)
      .map(
        (action): HostZoneEntry =>
          taskEntries.find((entry) => entry.action.key === key) ?? { action, role: 'secondary' },
      ),
  );
  const ordered = [
    ...pending,
    ...taskEntries.filter((entry) => !pendingKeys.includes(entry.action.key)),
  ];
  return ordered.flatMap((entry) => expandHostGroup(model, entry, scope));
}

function buildHostSection(input: RoomActionZoneInput): RoomZoneSection | null {
  const model = input.hostManagement;
  if (model === null) return null;
  const scope = zoneScope(input);
  const task = resolveHostTaskView(model, scope);
  const entries = listHostTaskActions(model, task, scope);
  const message = task?.body.kind === 'message' ? task.body.text : null;
  if (entries.length === 0 && message === null) return null;
  return {
    owner: 'host',
    title: null,
    portrait: null,
    message,
    note: task?.note ?? null,
    keys: entries.map(({ action, role }) => toZoneKey(hostZoneKeyId(action.key), action, role)),
  };
}

interface LookupCandidate {
  readonly id: string;
  readonly owner: 'player' | 'host' | 'room';
  readonly action: RoomAction;
  readonly slot: RoomLookupSlot;
}

function toLookupCandidate(
  id: string,
  owner: LookupCandidate['owner'],
  action: RoomAction,
): readonly LookupCandidate[] {
  return action.slot === undefined ? [] : [{ id, owner, action, slot: action.slot }];
}

/**
 * Every action that declares a lookup slot and is not this step's move: the viewer's lookups, then
 * the host's (a host key the task holds is this step's move). The zone owns them whether or not it
 * shows them, so the menu never lists one.
 */
function listLookupCandidates(
  input: RoomActionZoneInput,
  hostSection: RoomZoneSection | null,
): readonly LookupCandidate[] {
  const player = input.playerActions.actions
    .filter(isPlayerLookup)
    .flatMap((action) => toLookupCandidate(playerZoneKeyId(action.key), 'player', action));
  const hostKeyIds = new Set(hostSection === null ? [] : hostSection.keys.map((key) => key.id));
  const host = (input.hostManagement === null ? [] : input.hostManagement.actions)
    .filter((action) => !hostKeyIds.has(hostZoneKeyId(action.key)))
    .flatMap((action) => toLookupCandidate(hostZoneKeyId(action.key), 'host', action));
  const room = input.roomLookups.map((entry): LookupCandidate => ({
    id: entry.id,
    owner: 'room',
    action: entry.action,
    slot: entry.action.slot,
  }));
  // In the record cell the host's own record comes first (昨夜信息｜警长详情).
  return [...host, ...player, ...room];
}

/**
 * The lookup bar: a record shows only once the round has a settled record (each game declares it,
 * the zone filters). One key per slot, the record one per owner, and at most five cells in its row.
 */
function buildLookups(
  input: RoomActionZoneInput,
  candidates: readonly LookupCandidate[],
): readonly RoomZoneLookupKey[] {
  const scope = zoneScope(input);
  // One key per slot, settled or not; only the record cell holds one per owner: the host's own
  // record (昨夜信息) beside the table's.
  const seen = new Set<string>();
  for (const { owner, slot } of candidates) {
    const cell = slot.kind === 'record' ? `${owner}:${slot.kind}` : slot.kind;
    if (seen.has(cell)) {
      throw roomInvariantError(
        'Lookup bar declares a slot twice',
        scope,
        'zone-lookup-slot-duplicate',
        candidates.filter((entry) => entry.slot.kind === slot.kind).map((entry) => entry.id),
      );
    }
    seen.add(cell);
  }
  const shown = candidates.flatMap(({ id, action, slot }) => {
    if (slot.kind === 'record' && !slot.hasSettledRecord) return [];
    if (action.icon === undefined) {
      throw roomInvariantError('Lookup key has no icon', scope, 'zone-lookup-icon-missing', [id]);
    }
    return [toLookupKey(id, action, slot, action.icon)];
  });
  if (shown.length > LOOKUP_BAR_MAX_CELLS) {
    throw roomInvariantError(
      `Lookup bar holds more than ${LOOKUP_BAR_MAX_CELLS} cells`,
      scope,
      'zone-lookup-overflow',
      shown.map((key) => key.id),
    );
  }
  return arrangeZoneRows(shown, { kind: 'lookup', slotOf: (key) => key.slot }).flat();
}

function toLookupKey(
  id: string,
  action: RoomAction,
  slot: RoomLookupSlot,
  icon: IoniconName,
): RoomZoneLookupKey {
  return {
    id,
    label: slot.label,
    drawing: action.drawing,
    accessibleLabel: lookupAccessibleName(slot),
    slot: slot.kind,
    icon,
    press: action.press,
    opensDialog: action.opensDialog ?? false,
    confirmation: action.confirmation ?? null,
    testID: action.testID,
  };
}

function assertZoneKeys(scope: RoomInvariantScope, keys: readonly RoomZonePressable[]): void {
  const ids = new Set<string>();
  for (const key of keys) {
    if (ids.has(key.id)) {
      throw roomInvariantError('Zone declares a key twice', scope, 'zone-key-duplicate', [key.id]);
    }
    if (key.press.kind === 'blocked' && key.press.reason?.trim() === '') {
      throw roomInvariantError(
        'Zone key has an empty blocked reason',
        scope,
        'zone-key-empty-reason',
        [key.id],
      );
    }
    ids.add(key.id);
  }
}

/** A host key steps down beside the viewer's own awaited action: the zone has one filled key. */
function yieldPrimary(section: RoomZoneSection): RoomZoneSection {
  return {
    ...section,
    keys: section.keys.map((key) => (key.role === 'primary' ? { ...key, role: 'secondary' } : key)),
  };
}

interface ZoneTiers {
  readonly sections: readonly RoomZoneSection[];
  readonly lookups: readonly RoomZoneLookupKey[];
  /** Every lookup the zone owns, shown or not. */
  readonly lookupIds: readonly string[];
}

/**
 * This step's sections — the viewer's own actions first, then the host's task; when the viewer's
 * own section has a filled key, the host's filled key becomes secondary, still visible and
 * pressable — and the lookup bar.
 */
function buildZoneTiers(input: RoomActionZoneInput): ZoneTiers {
  const player = buildPlayerSection(input);
  const host = buildHostSection(input);
  const playerHasPrimary = player?.keys.some((key) => key.role === 'primary') === true;
  const sections = [player, host === null || !playerHasPrimary ? host : yieldPrimary(host)].flatMap(
    (section) => (section === null ? [] : [section]),
  );
  const candidates = listLookupCandidates(input, host);
  const lookups = buildLookups(input, candidates);
  assertZoneKeys(zoneScope(input), [...sections.flatMap((section) => section.keys), ...lookups]);
  return { sections, lookups, lookupIds: candidates.map((candidate) => candidate.id) };
}

/**
 * The ids of every action the zone owns — this step's keys and every lookup, shown or not (hidden
 * by narration, a record not yet settled); the menu leaves these out.
 */
export function listRoomZoneKeyIds(input: RoomActionZoneInput): ReadonlySet<string> {
  const tiers = buildZoneTiers(input);
  return new Set([
    ...tiers.sections.flatMap((section) => section.keys.map((key) => key.id)),
    ...tiers.lookupIds,
  ]);
}

/**
 * Projects the room's action models into the action zone. Narration hides the whole zone, lookup
 * bar included (A12); an interaction replaces this step's tier and leaves the lookup bar.
 */
export function buildRoomActionZone(input: RoomActionZoneInput): RoomActionZoneModel {
  if (input.isHidden) return { kind: 'absent' };
  const { sections, lookups } = buildZoneTiers(input);
  if (input.interaction !== null) {
    return { kind: 'interaction', interaction: input.interaction, lookups };
  }
  if (sections.length === 0 && lookups.length === 0) return { kind: 'absent' };
  return { kind: 'choices', sections, seatHint: input.seatHint, lookups };
}
