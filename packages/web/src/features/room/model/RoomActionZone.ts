/**
 * The action zone: the one docked area that holds what the viewer can do in the game right now.
 *
 * `buildRoomActionZone` projects the room's action models into it without depending on React
 * (docs/room-action-zone-design.md §4.3). The rule reads only declared fields, never a game or a
 * role: every pending action and every game action of the current phase stands in the zone, the
 * host's current task stands under it, and everything else belongs to the menu.
 */

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import type { RolePortraitImage } from '@/components/RolePortrait';

import { resolveHostTaskView, type RoomHostTaskView } from './resolveHostTaskView';
import {
  resolveCommandActionState,
  type RoomAction,
  type RoomActionConfirmation,
  type RoomActionState,
  type RoomHostAction,
  type RoomPlayerAction,
  type RoomPlayerStanding,
} from './RoomAction';
import type { RoomHostManagementModel } from './RoomHostManagement';
import { roomInvariantError, type RoomInvariantScope } from './roomInvariant';
import type { RoomPlayerActionModel } from './RoomPlayerActions';

/**
 * How a key is drawn: the one thing to do now, an important move that is not the thing to do now
 * (`tonal`), what else may be done, and the entry to a step that cannot be undone (asked again in
 * place before it runs).
 */
export type RoomZoneKeyRole = 'primary' | 'tonal' | 'secondary' | 'danger-entry';

export interface RoomZoneKey {
  /** Unique in the room: the owner and the action key. Shared with the menu to place an action once. */
  readonly id: string;
  readonly label: string;
  readonly role: RoomZoneKeyRole;
  readonly state: RoomActionState;
  readonly opensDialog: boolean;
  readonly confirmation: RoomActionConfirmation | null;
  readonly testID: string | undefined;
}

export interface RoomZoneSection {
  /**
   * `reference`: what the viewer looks up (a viewed identity card, 本局复盘, 警长详情, 对局记录),
   * last, under no step or task.
   */
  readonly owner: 'player' | 'host' | 'reference';
  /** The step or group the keys belong to; null when the keys name themselves. */
  readonly title: string | null;
  /** The role the viewer's step is shown as; null for the host's task and outside a step. */
  readonly portrait: RolePortraitImage | null;
  /** The host task's message; a player's guidance stays in the status bar. */
  readonly message: string | null;
  readonly note: string | null;
  /** Progress of a multi-step host flow. */
  readonly steps: RoomHostTaskView['steps'];
  readonly keys: readonly RoomZoneKey[];
}

/** The viewer's current step as the zone heads it: its title and the role it is shown as. */
export interface RoomStepHeading {
  readonly title: string;
  /** Null when the viewer is not this step's actor, or the step is not a role's (a day power). */
  readonly portrait: RolePortraitImage | null;
}

/**
 * An interaction in progress. It replaces the zone's choices until it ends. `portrait` is the
 * role whose step asks it; null when the interaction is not a role's night step (a room key's
 * confirmation, a day power, an endgame choice).
 */
export type RoomZoneInteraction =
  | {
      readonly kind: 'confirm';
      readonly portrait: RolePortraitImage | null;
      /** The step the question belongs to; null when the question stands alone. */
      readonly context: string | null;
      readonly title: string;
      readonly body: string | null;
      readonly tone: 'default' | 'danger';
      readonly confirmLabel: string;
      readonly isSubmitting: boolean;
      readonly onConfirm: () => void;
      readonly onCancel: () => void;
    }
  | {
      readonly kind: 'notice';
      readonly portrait: RolePortraitImage | null;
      /** A step's result being announced, rather than information to read. */
      readonly isResult: boolean;
      readonly title: string;
      readonly text: string;
      readonly isSubmitting: boolean;
      readonly onAcknowledge: () => void;
    }
  | {
      readonly kind: 'selecting';
      readonly portrait: RolePortraitImage | null;
      readonly context: string | null;
      readonly title: string;
      readonly confirmLabel: string;
      readonly canConfirm: boolean;
      readonly onConfirm: () => void;
      /** Null when the selection cannot be left (the step's only action). */
      readonly onCancel: (() => void) | null;
    };

export type RoomActionZoneModel =
  | { readonly kind: 'absent' }
  | { readonly kind: 'interaction'; readonly interaction: RoomZoneInteraction }
  | {
      readonly kind: 'choices';
      readonly sections: readonly RoomZoneSection[];
      /** Shown while seats take the tap directly, e.g. 「点座位查验」. */
      readonly seatHint: string | null;
    };

export interface RoomActionZoneInput {
  /** The room's game: with `phase` and `stepId`, the scope a broken invariant reports under. */
  readonly gameType: GameType;
  readonly phase: string;
  /** The game's step inside its phase, verbatim (`RoomShellModel.step`). */
  readonly stepId: string | null;
  /** Narration plays: nothing can be acted on. */
  readonly isHidden: boolean;
  readonly isSubmitting: boolean;
  readonly pendingActionKey: string | null;
  readonly playerActions: RoomPlayerActionModel;
  readonly hostManagement: RoomHostManagementModel | null;
  readonly interaction: RoomZoneInteraction | null;
  /** The viewer's current step: the title when the actions are not grouped, and its portrait. */
  readonly step: RoomStepHeading | null;
  readonly seatHint: string | null;
}

/** The id a player action carries in the zone and the menu. */
export function playerZoneKeyId(actionKey: string): string {
  return `player:${actionKey}`;
}

/** The id a host action carries in the zone and the menu. */
export function hostZoneKeyId(actionKey: string): string {
  return `host:${actionKey}`;
}

/** Resolves the room's single-flight lock for a command; an action that opens a dialog owns its own. */
export function resolveRoomActionState(
  action: RoomAction,
  submission: { readonly isSubmitting: boolean; readonly pendingActionKey: string | null },
): RoomActionState {
  if (action.opensDialog === true) return action.state;
  return resolveCommandActionState({
    key: action.key,
    isSubmitting: submission.isSubmitting,
    pendingActionKey: submission.pendingActionKey,
    whenIdle: action.state,
  });
}

function toZoneKey(
  id: string,
  action: RoomAction,
  role: RoomZoneKeyRole,
  input: RoomActionZoneInput,
): RoomZoneKey {
  return {
    id,
    label: action.label,
    role: action.category === 'danger' ? 'danger-entry' : role,
    state: resolveRoomActionState(action, input),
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
  // A group is one step's choices; what the viewer looks up stands in the zone's last section.
  const references = group.actions.filter((action) => action.standing === 'reference');
  if (references.length > 0) {
    throw roomInvariantError(
      'Player group holds a reference action',
      zoneScope(input),
      'player-group-reference',
      references.map((action) => action.key),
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
  reference: 'secondary',
} as const satisfies Record<RoomPlayerStanding, RoomZoneKeyRole>;

/** Whether a player action stands in the zone, and how; null sends it to the menu. */
function resolvePlayerKeyRole(action: RoomPlayerAction): RoomZoneKeyRole | null {
  if (action.standing !== 'awaited' && action.category !== 'player') return null;
  return ROLE_OF_STANDING[action.standing];
}

function buildPlayerSection(input: RoomActionZoneInput): RoomZoneSection | null {
  assertPlayerGroup(input);
  const { actions, group } = input.playerActions;
  const keys = actions.flatMap((action) => {
    if (action.standing === 'reference') return [];
    const role = resolvePlayerKeyRole(action);
    return role === null ? [] : [toZoneKey(playerZoneKeyId(action.key), action, role, input)];
  });
  const groupKeys =
    group === null
      ? []
      : group.actions.map((action) =>
          toZoneKey(playerZoneKeyId(action.key), action, ROLE_OF_STANDING[action.standing], input),
        );
  const allKeys = [...groupKeys, ...keys];
  if (allKeys.length === 0 && input.seatHint === null) return null;
  return {
    owner: 'player',
    title: group?.label ?? (input.step === null ? null : input.step.title),
    portrait: input.step === null ? null : input.step.portrait,
    message: null,
    note: null,
    steps: null,
    keys: allKeys,
  };
}

/**
 * What the viewer looks up stands in its own last section, so it never reads as a choice of the
 * step above it nor sits over the host's task (用户 2026-12-05).
 */
function buildReferenceSection(input: RoomActionZoneInput): RoomZoneSection | null {
  const keys = input.playerActions.actions
    .filter((action) => action.standing === 'reference')
    .map((action) =>
      toZoneKey(playerZoneKeyId(action.key), action, ROLE_OF_STANDING.reference, input),
    );
  if (keys.length === 0) return null;
  return {
    owner: 'reference',
    title: null,
    portrait: null,
    message: null,
    note: null,
    steps: null,
    keys,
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
 * The host's keys: only the task's declared action (an action task's action, a choice's
 * `primary`) is filled; a choice's other moves, the outstanding keys and a message's escape are
 * secondary.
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
      : body.kind === 'action'
        ? [{ action: body.action, role: 'primary' }]
        : body.kind === 'choice'
          ? [
              { action: body.primary, role: 'primary' },
              ...body.secondaries.map((action) => ({ action, role: 'secondary' as const })),
            ]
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
    steps: task?.steps ?? null,
    keys: entries.map(({ action, role }) =>
      toZoneKey(hostZoneKeyId(action.key), action, role, input),
    ),
  };
}

function assertZoneKeys(scope: RoomInvariantScope, sections: readonly RoomZoneSection[]): void {
  const ids = new Set<string>();
  for (const key of sections.flatMap((section) => section.keys)) {
    if (ids.has(key.id)) {
      throw roomInvariantError('Zone declares a key twice', scope, 'zone-key-duplicate', [key.id]);
    }
    if (key.state.kind === 'blocked' && key.state.reason?.trim() === '') {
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

/**
 * The sections of the zone's choices: the viewer's own actions first, then the host's task, then
 * what the viewer looks up. When
 * the viewer's own section has a filled key, the host's filled key becomes secondary; it stays
 * visible and pressable.
 */
function buildZoneSections(input: RoomActionZoneInput): readonly RoomZoneSection[] {
  const player = buildPlayerSection(input);
  const host = buildHostSection(input);
  const playerHasPrimary = player?.keys.some((key) => key.role === 'primary') === true;
  const sections = [
    player,
    host === null || !playerHasPrimary ? host : yieldPrimary(host),
    buildReferenceSection(input),
  ].flatMap((section) => (section === null ? [] : [section]));
  assertZoneKeys(zoneScope(input), sections);
  return sections;
}

/**
 * The ids of every action standing in the zone; the menu leaves these out. While the zone is hidden
 * or an interaction holds it, what the viewer looks up (`standing: 'reference'`) is not shown
 * there, so the menu carries it instead.
 */
export function listRoomZoneKeyIds(input: RoomActionZoneInput): ReadonlySet<string> {
  const zoneShowsReference = !input.isHidden && input.interaction === null;
  return new Set(
    buildZoneSections(input)
      .filter((section) => zoneShowsReference || section.owner !== 'reference')
      .flatMap((section) => section.keys.map((key) => key.id)),
  );
}

/** Projects the room's action models into the action zone. */
export function buildRoomActionZone(input: RoomActionZoneInput): RoomActionZoneModel {
  if (input.isHidden) return { kind: 'absent' };
  if (input.interaction !== null) return { kind: 'interaction', interaction: input.interaction };
  const sections = buildZoneSections(input);
  if (sections.length === 0) return { kind: 'absent' };
  return { kind: 'choices', sections, seatHint: input.seatHint };
}
