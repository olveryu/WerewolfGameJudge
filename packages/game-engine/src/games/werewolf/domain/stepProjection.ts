import { formatSeat } from '../../../platform/room/formatSeat';
import {
  defineCopy,
  describeStepConfirmation,
  presentStep,
  renderCopy,
  STEP_COPY,
  STEP_SKIP_ACTION_KEY,
  type StepPresentation,
  type StepSubmission,
} from '../../../platform/steps';
import { getWerewolfShownRoleId } from '../roles/catalog';
import {
  getWerewolfRoleDefinition,
  getWerewolfStepOwnerRoleId,
  WEREWOLF_STEP_DEFINITIONS,
} from '../roles/nightPlan';
import {
  createWerewolfStepRuntime,
  decideWerewolfGroupBotAcknowledgements,
} from '../roles/nightRuntime';
import { GameStatus } from './models';
import { guardWerewolfNarrationHold } from './narrationHold';
import type { GameState } from './protocol/types';

const COPY = defineCopy({
  wolfAbstained: '放弃袭击',
  wolfAttack: '袭击{seat}',
  numberedRole: '{number}号{name}',
});

export type WerewolfStepSeatStatus =
  { readonly kind: 'ready' } | { readonly kind: 'vote'; readonly label: string };

export interface WerewolfStepView {
  readonly step: StepPresentation | null;
  readonly wolfPackSeats: readonly number[] | null;
  readonly seatStatuses: Readonly<Record<number, WerewolfStepSeatStatus>>;
  readonly canAcknowledgeBots: boolean;
  readonly progressKind: 'vote' | 'confirmation' | null;
}

/** Project only the current viewer's actions and the status they may see. */
/** Where the night stands: the current step's position and the role it is announced as. */
export interface WerewolfNightProgress {
  readonly current: number;
  readonly total: number;
  readonly label: string;
}

/** The night's progress while a step is live; null outside the night. */
export function getWerewolfNightProgress(state: GameState): WerewolfNightProgress | null {
  const night = state.nightState;
  const current = night?.slice.current ?? null;
  if (state.status !== GameStatus.Ongoing || night === null || current === null) return null;
  const ownerRoleId = getWerewolfStepOwnerRoleId(state.templateRoles, current.stepId);
  if (ownerRoleId === null) {
    throw new Error(`[FAIL-FAST] Night step ${current.stepId} has no role on this board`);
  }
  // A disguised role is announced under the name it is disguised as.
  const name = getWerewolfRoleDefinition(getWerewolfShownRoleId(ownerRoleId)).card.name;
  const number = state.seerLabelMap?.[ownerRoleId];
  return {
    current: current.serial,
    total: night.slice.order.length,
    label: number === undefined ? name : renderCopy(COPY.numberedRole, { number, name }),
  };
}

export function projectWerewolfStep(
  state: GameState,
  viewerSeat: number | null,
  isHost: boolean,
): WerewolfStepView {
  const night = state.nightState;
  if (state.status !== GameStatus.Ongoing || night === null || night.slice.current === null) {
    return {
      step: null,
      wolfPackSeats: null,
      seatStatuses: {},
      canAcknowledgeBots: false,
      progressKind: null,
    };
  }
  const runtime = createWerewolfStepRuntime(null);
  const step = presentStep(runtime, state, viewerSeat);
  const currentId = night.slice.current.stepId;
  const viewerIdentity = viewerSeat === null ? undefined : night.roles.identities[viewerSeat];
  const viewerRole =
    viewerIdentity === undefined ? null : getWerewolfRoleDefinition(viewerIdentity.currentRole);
  const packViewers = WEREWOLF_STEP_DEFINITIONS[currentId]?.wolfPackViewers;
  const canSeePack =
    viewerRole !== null &&
    (packViewers === 'wolfVoters'
      ? viewerRole.traits.recognition?.participatesInWolfVote === true
      : packViewers === 'owner' &&
        viewerIdentity?.currentRole === getWerewolfStepOwnerRoleId(state.templateRoles, currentId));
  const wolfPackSeats = canSeePack
    ? night.roles.seatedSeats.filter((seat) => {
        const identity = night.roles.identities[seat];
        if (identity === undefined) throw new Error(`[FAIL-FAST] Missing night identity ${seat}`);
        return (
          getWerewolfRoleDefinition(identity.currentRole).traits.recognition?.canSeeWolves === true
        );
      })
    : null;
  const seatStatuses: Record<number, WerewolfStepSeatStatus> = {};
  const definition = runtime.definitions[currentId];
  if (definition === undefined) throw new Error(`[FAIL-FAST] Unknown night step ${currentId}`);
  const record = night.slice.records[currentId] ?? { bySeat: {} };
  if (definition.audience === 'allSeats') {
    const viewKeys = new Set(
      definition.actions.filter((action) => action.kind === 'view').map((action) => action.key),
    );
    for (const [seat, entry] of Object.entries(record.bySeat)) {
      if (entry?.submissions.some((submission) => viewKeys.has(submission.actionKey))) {
        seatStatuses[Number(seat)] = { kind: 'ready' };
      }
    }
  }
  if (currentId === 'wolfKill' && canSeePack) {
    for (const vote of night.facts.wolfVotes ?? []) {
      seatStatuses[vote.actorSeat] = {
        kind: 'vote',
        label:
          vote.chosenSeat === null
            ? COPY.wolfAbstained
            : renderCopy(COPY.wolfAttack, { seat: formatSeat(vote.chosenSeat) }),
      };
    }
  }
  return {
    step,
    wolfPackSeats,
    seatStatuses,
    canAcknowledgeBots: isHost && hasGroupBotAcknowledgements(state),
    progressKind: definition.actions.some((action) => action.commit === 'revisable')
      ? 'vote'
      : 'confirmation',
  };
}

/** The host may acknowledge bots exactly when the engine would accept `werewolf.step.ackBots`. */
function hasGroupBotAcknowledgements(state: GameState): boolean {
  return (
    guardWerewolfNarrationHold(state, 'werewolf.step.ackBots') === null &&
    decideWerewolfGroupBotAcknowledgements(state).kind === 'accept'
  );
}

/** Describe a confirmation using the same role definition as submission. */
export function describeWerewolfStepConfirmation(
  state: GameState,
  viewerSeat: number,
  selection: Pick<StepSubmission, 'actionKey' | 'seats' | 'cardIndex'>,
): ReturnType<typeof describeStepConfirmation> {
  if (state.status !== GameStatus.Ongoing || state.nightState === null) {
    throw new Error('[FAIL-FAST] Cannot describe an inactive night step');
  }
  return describeStepConfirmation(createWerewolfStepRuntime(null), state, viewerSeat, selection);
}

/** Render a choice from public options and the role's pure phrase, without the night runtime. */
export function describeWerewolfViewConfirmation(
  step: StepPresentation | null,
  selection: Pick<StepSubmission, 'actionKey' | 'seats' | 'cardIndex'>,
): ReturnType<typeof describeStepConfirmation> {
  const shown = step?.actions.find((action) => action.key === selection.actionKey);
  if (!step || !shown || shown.availability.kind !== 'available')
    throw new Error('[FAIL-FAST] Missing offered action');
  const action = WEREWOLF_STEP_DEFINITIONS[step.stepId]?.actions.find(
    (entry) => entry.key === shown.key,
  );
  let phrase = shown.label;
  if (shown.key !== STEP_SKIP_ACTION_KEY) {
    if (!action || action.kind !== shown.kind) throw new Error('[FAIL-FAST] Unregistered action');
    if (action.kind === 'pickSeats') {
      const seats = selection.seats ?? [];
      phrase =
        action.phrase?.(seats) ??
        `${action.name}${seats.map(formatSeat).join(STEP_COPY.seatListSeparator)}`;
    } else if (action.kind === 'pickCard' && shown.kind === 'pickCard') {
      const card = shown.cards.find((entry) => entry.index === selection.cardIndex);
      if (!card) throw new Error('[FAIL-FAST] Missing offered card');
      phrase = action.phrase(card);
    }
  }
  return {
    title: renderCopy(STEP_COPY.confirmationTitle, { phrase }),
    body: null,
    tone: action?.kind === 'direct' ? (action.tone ?? 'default') : 'default',
  };
}
