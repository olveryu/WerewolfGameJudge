import type { RoleId } from '../domain/models';
import {
  WEREWOLF_ROLE_DEFINITIONS,
  WEREWOLF_SHARED_STEP_OWNER_ROLE_ID,
  WEREWOLF_SHARED_STEPS,
  type WerewolfConversionDeclaration,
  type WerewolfNightFacts,
  type WerewolfRoleDefinition,
  type WerewolfRoleState,
  type WerewolfRoleStepContext,
  type WerewolfRoleStepDefinition,
} from '.';
import { getWerewolfShownRoleId, isValidRoleId } from './catalog';
import { withConversionLock } from './conversion';
import {
  getActiveRoleIds,
  getSeatIdentity,
  grantBorrowedAbility,
  replaceCurrentRole,
} from './identity';
import type { WerewolfNightState } from './nightState';
import { NIGHT_STEP_ORDER } from './nightStepOrder';

/** A runtime step: a role module's step with the role it is shown as to its actor. */
export type WerewolfRoleStep = WerewolfRoleStepDefinition & {
  readonly portrait: (context: WerewolfRoleStepContext) => string;
};

export interface WerewolfNightDeal {
  readonly seats: readonly { readonly seat: number; readonly role: RoleId }[];
  readonly templateRoles: readonly RoleId[];
  readonly seerLabelMap: Readonly<Record<string, number>>;
  readonly witchCanSelfHeal: boolean;
}

export interface PlannedWerewolfStep {
  readonly roleId: RoleId;
  readonly stepId: string;
}

export const EMPTY_WEREWOLF_NIGHT_FACTS: WerewolfNightFacts = {
  selections: [],
  identityChanges: [],
  cardSelections: [],
  disabledAbilities: [],
  deathEffects: [],
};

const ROLE_BY_ID = new Map<string, WerewolfRoleDefinition>(
  WEREWOLF_ROLE_DEFINITIONS.map((role) => [role.id, role]),
);

export function getWerewolfRoleDefinition(roleId: string): WerewolfRoleDefinition {
  const role = ROLE_BY_ID.get(roleId);
  if (role === undefined) throw new Error(`[FAIL-FAST] Missing new role ${roleId}`);
  return role;
}

/** Use the actual landing seat and final deaths, never an attack that may still be prevented. */
export function getDawnTransformations(night: WerewolfNightState) {
  const deaths = night.resolution?.deaths;
  if (!deaths?.length) return [];
  return night.facts.selections.flatMap(({ roleId, actorSeat, landingSeat }) => {
    const rule = getWerewolfRoleDefinition(roleId).onTargetDeath;
    if (!rule || !deaths.includes(landingSeat) || deaths.includes(actorSeat)) return [];
    if (night.conversion?.outcome === 'converted' && night.conversion.targetSeat === actorSeat)
      return [];
    const identity = getSeatIdentity(night.roles.identities, actorSeat);
    if (
      identity.dealtRole !== roleId &&
      !getActiveRoleIds(identity).includes(roleId) &&
      !night.facts.identityChanges.some(
        (change) => change.seat === actorSeat && change.roleId === roleId,
      )
    ) {
      throw new Error(`[FAIL-FAST] Seat ${actorSeat} never held ${roleId} before dawn`);
    }
    if (!isValidRoleId(rule.becomesRoleId)) {
      throw new Error(`[FAIL-FAST] Invalid dawn role ${rule.becomesRoleId} for ${roleId}`);
    }
    return [{ seat: actorSeat, roleId, becomesRoleId: rule.becomesRoleId, view: rule.view }];
  });
}

function getWerewolfConversionDeclaration(roleId: string): WerewolfConversionDeclaration {
  const declaration = getWerewolfRoleDefinition(roleId).conversion;
  if (declaration === undefined) {
    throw new Error(`[FAIL-FAST] ${roleId} converted a player but declares no conversion`);
  }
  return declaration;
}

/** The role on this board that can convert another player, with its rule; null when none can. */
export function getWerewolfBoardConversion(
  templateRoles: readonly string[],
): { readonly roleId: string; readonly declaration: WerewolfConversionDeclaration } | null {
  const converting = [...new Set(templateRoles)].flatMap((roleId) => {
    const declaration = getWerewolfRoleDefinition(roleId).conversion;
    return declaration === undefined ? [] : [{ roleId, declaration }];
  });
  if (converting.length > 1) {
    throw new Error('[FAIL-FAST] A board holds more than one converting role');
  }
  return converting[0] ?? null;
}

function createWerewolfStepDefinitions(): Readonly<Record<string, WerewolfRoleStep>> {
  const definitions: Record<string, WerewolfRoleStep> = {};
  for (const role of WEREWOLF_ROLE_DEFINITIONS) {
    for (const step of role.steps) {
      if (definitions[step.id] !== undefined) {
        throw new Error(`[FAIL-FAST] Duplicate new step ${step.id}`);
      }
      definitions[step.id] = withPortrait(
        withConversionLock(step, role.id, getWerewolfConversionDeclaration),
        role.id,
      );
    }
  }
  for (const step of WEREWOLF_SHARED_STEPS) {
    if (definitions[step.id] !== undefined) {
      throw new Error(`[FAIL-FAST] Duplicate new step ${step.id}`);
    }
    definitions[step.id] = withPortrait(step, WEREWOLF_SHARED_STEP_OWNER_ROLE_ID);
  }
  return definitions;
}

/** A step is shown as the role that owns it, under that role's disguise. */
function withPortrait(step: WerewolfRoleStepDefinition, ownerRoleId: string): WerewolfRoleStep {
  const shownRoleId = getWerewolfShownRoleId(ownerRoleId);
  return { ...step, portrait: () => shownRoleId };
}

export const WEREWOLF_STEP_DEFINITIONS = createWerewolfStepDefinitions();

export function isWerewolfStepId(value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(WEREWOLF_STEP_DEFINITIONS, value);
}

export function createWerewolfRoleState(deal: WerewolfNightDeal): WerewolfRoleState {
  return {
    identities: Object.fromEntries(
      deal.seats.map(({ seat, role }) => [
        seat,
        { dealtRole: role, currentRole: role, borrowedAbilityRole: null },
      ]),
    ),
    location: { swap: null },
    sight: { roleOverridesBySeat: {} },
    seatedSeats: deal.seats.map((player) => player.seat).sort((a, b) => a - b),
    rules: { witchCanSelfHeal: deal.witchCanSelfHeal },
  };
}

/** The role on this board that owns `stepId`; the shared wolf step belongs to the wolves. */
export function getWerewolfStepOwnerRoleId(
  templateRoles: readonly string[],
  stepId: string,
): string | null {
  if (WEREWOLF_SHARED_STEPS.some((step) => step.id === stepId))
    return WEREWOLF_SHARED_STEP_OWNER_ROLE_ID;
  return (
    templateRoles.find((role) =>
      getWerewolfRoleDefinition(role).steps.some((step) => step.id === stepId),
    ) ?? null
  );
}

/** Every step this board plays, with the role that owns it, in no particular order. */
function getWerewolfPlannedStepOwners(
  templateRoles: readonly RoleId[],
): ReadonlyMap<string, PlannedWerewolfStep> {
  const stepsById = new Map<string, PlannedWerewolfStep>();
  for (const roleId of new Set(templateRoles)) {
    for (const step of getWerewolfRoleDefinition(roleId).steps) {
      if (stepsById.has(step.id)) throw new Error(`[FAIL-FAST] Duplicate new step ${step.id}`);
      stepsById.set(step.id, { roleId, stepId: step.id });
    }
  }
  if (
    templateRoles.some(
      (roleId) =>
        getWerewolfRoleDefinition(roleId).traits.recognition?.participatesInWolfVote === true,
    )
  ) {
    for (const step of WEREWOLF_SHARED_STEPS) {
      stepsById.set(step.id, { roleId: WEREWOLF_SHARED_STEP_OWNER_ROLE_ID, stepId: step.id });
    }
  }
  return stepsById;
}

/**
 * Every role portrait this board can show: each card, the identity a disguised card shows its
 * holder, and the role every planned night step is shown as (the wolf attack's wolf even when
 * the board holds no plain wolf card).
 */
export function getWerewolfBoardPortraitRoleIds(
  templateRoles: readonly RoleId[],
): readonly RoleId[] {
  // The same rule `withPortrait` gives every step: its owner, under the owner's disguise.
  const stepRoles = [...getWerewolfPlannedStepOwners(templateRoles).values()].map(({ roleId }) =>
    getWerewolfShownRoleId(roleId),
  );
  return [
    ...new Set([...templateRoles, ...templateRoles.map(getWerewolfShownRoleId), ...stepRoles]),
  ];
}

export function createWerewolfNightPlan(deal: WerewolfNightDeal): readonly PlannedWerewolfStep[] {
  const stepsById = getWerewolfPlannedStepOwners(deal.templateRoles);
  const ordered = NIGHT_STEP_ORDER.flatMap((stepId) => {
    const step = stepsById.get(stepId);
    return step === undefined ? [] : [step];
  });
  if (ordered.length !== stepsById.size) {
    throw new Error('[FAIL-FAST] A new role step is missing from the canonical night order');
  }
  const labeled = ordered
    .map((step, index) => ({ step, index, label: deal.seerLabelMap[step.roleId] }))
    .filter((entry) => entry.label !== undefined);
  const indices = labeled.map((entry) => entry.index);
  labeled.sort((first, second) => (first.label ?? 0) - (second.label ?? 0));
  for (const [index, target] of indices.entries()) {
    const entry = labeled[index];
    if (entry === undefined) throw new Error('[FAIL-FAST] Missing ordered seer step');
    ordered[target] = entry.step;
  }
  return ordered;
}

export function mergeWerewolfNightFacts(
  previous: WerewolfNightFacts,
  emitted: Partial<WerewolfNightFacts>,
): WerewolfNightFacts {
  const updatedVoters = new Set((emitted.wolfVotes ?? []).map((vote) => vote.actorSeat));
  return {
    selections: [...previous.selections, ...(emitted.selections ?? [])],
    identityChanges: [...previous.identityChanges, ...(emitted.identityChanges ?? [])],
    cardSelections: [...previous.cardSelections, ...(emitted.cardSelections ?? [])],
    disabledAbilities: [...previous.disabledAbilities, ...(emitted.disabledAbilities ?? [])],
    deathEffects: [...previous.deathEffects, ...(emitted.deathEffects ?? [])],
    wolfVotes: [
      ...(previous.wolfVotes ?? []).filter((vote) => !updatedVoters.has(vote.actorSeat)),
      ...(emitted.wolfVotes ?? []),
    ],
    locationSwaps: [...(previous.locationSwaps ?? []), ...(emitted.locationSwaps ?? [])],
    factionChanges: [...(previous.factionChanges ?? []), ...(emitted.factionChanges ?? [])],
    conversionAttempts: [
      ...(previous.conversionAttempts ?? []),
      ...(emitted.conversionAttempts ?? []),
    ],
    wolfGirlConfessions: [
      ...(previous.wolfGirlConfessions ?? []),
      ...(emitted.wolfGirlConfessions ?? []),
    ],
    sightOverrides: [...(previous.sightOverrides ?? []), ...(emitted.sightOverrides ?? [])],
    reflections: [...(previous.reflections ?? []), ...(emitted.reflections ?? [])],
    conversions: [...(previous.conversions ?? []), ...(emitted.conversions ?? [])],
  };
}

export function applyWerewolfRoleFacts(
  state: WerewolfRoleState,
  emitted: Partial<WerewolfNightFacts>,
): WerewolfRoleState {
  let identities = state.identities;
  for (const change of emitted.identityChanges ?? []) {
    identities =
      change.kind === 'replaceCurrentRole'
        ? replaceCurrentRole(identities, change.seat, change.roleId)
        : grantBorrowedAbility(identities, change.seat, change.roleId);
  }
  const swaps = emitted.locationSwaps ?? [];
  if (swaps.length > 1) throw new Error('[FAIL-FAST] One step emitted multiple seat swaps');
  const roleOverridesBySeat = { ...state.sight.roleOverridesBySeat };
  for (const override of emitted.sightOverrides ?? []) {
    roleOverridesBySeat[override.seat] = override.roleId;
  }
  return {
    ...state,
    identities,
    location: swaps[0] === undefined ? state.location : { swap: swaps[0] },
    sight: { roleOverridesBySeat },
  };
}
