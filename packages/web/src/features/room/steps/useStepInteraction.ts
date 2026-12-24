import {
  defineCopy,
  type PresentedAction,
  renderCopy,
  STEP_RESULT_ACK_ACTION_KEY,
  STEP_STALE_MESSAGE,
  type StepPresentation,
  type StepSubmission,
} from '@game-judge/game-engine/platform/steps';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { z } from 'zod';

import type { ActionDrawing } from '@/components/ActionArt';
import { toast } from '@/components/AppToaster';
import type { KeyGroup } from '@/components/keyGroup';
import type { KeySpec, SubmitKey } from '@/components/keyPress';
import type { RolePortraitImage } from '@/components/RolePortrait';
import { usePickerLifetime } from '@/features/room/hooks/usePickerLifetime';
import type { RoomActionReadiness } from '@/features/room/hooks/useRoomActionReadiness';
import { type ScopedDraft, useScopedDraft } from '@/features/room/hooks/useScopedDraft';
import { useSeatPicking } from '@/features/room/hooks/useSeatPicking';
import {
  isNarrationSuspended,
  type RoomNarrationState,
} from '@/features/room/model/audioPlaybackLock';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import type { NightStepProgress } from '@/features/room/model/nightProgress';
import type { RoomPlayerAction } from '@/features/room/model/RoomAction';
import { COMMAND_IN_FLIGHT_REASON } from '@/features/room/model/RoomAction';
import type { RoomStepHeading, RoomZoneInteraction } from '@/features/room/model/RoomActionZone';
import { AUDIO_WAITING_LABEL } from '@/features/room/model/RoomPlayerActions';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

export type StepSelection = Pick<StepSubmission, 'actionKey' | 'seats' | 'cardIndex'>;

const COPY = defineCopy({
  actionUnavailable: '暂不可操作',
  seatUnavailable: '暂不可选',
  confirmAction: '确认{action}',
  confirm: '确定',
  view: '查看',
  seatHint: '点座位{action}',
  seatHintWithKeys: '点座位{action}，或选择下方操作',
  selecting: '已选 {count} 人，最多 {max} 人',
});

export interface StepConfirmation {
  readonly title: string;
  readonly body: string | null;
  readonly tone: 'default' | 'danger';
}

export interface StepDraftIdentity {
  readonly userId: string;
  readonly roomId: string;
}

type SeatAction = Extract<PresentedAction, { readonly kind: 'pickSeats' }>;
type CardAction = Extract<PresentedAction, { readonly kind: 'pickCard' }>;
type AskedAction = Extract<PresentedAction, { readonly kind: 'direct' | 'view' }>;

export interface StepCardPickerModel {
  readonly title: string;
  /** Only the step's actor opens the picker, so it always has the step's portrait. */
  readonly portrait: RolePortraitImage;
  readonly hint: string | null;
  readonly cards: CardAction['cards'];
  readonly selectedIndex: number | null;
  readonly onSelect: (cardIndex: number) => void;
  readonly onClose: () => void;
  /**
   * Narration plays or a durable command awaits the server: the confirm key is unavailable. Another
   * room command in flight holds it through the room's group.
   */
  readonly isBlocked: boolean;
  /** The sheet's own confirmation of the selected card; null until a card is selected. */
  readonly confirm: {
    readonly label: string;
    readonly note: string;
    /** A room submit key under the card action's key (`commandSubmitKey`). */
    readonly submit: SubmitKey;
  } | null;
}

export interface UseStepInteractionInput {
  readonly presentation: StepPresentation | null;
  /** Stable authenticated user and room identity for reload-safe seat drafts. */
  readonly draftIdentity: StepDraftIdentity;
  readonly describeConfirmation: (selection: StepSelection) => StepConfirmation;
  readonly submit: (submission: StepSubmission) => Promise<boolean>;
  /**
   * The room's narration state. Narration holds every step key and seat pick through the shared
   * playback lock (`isNarrationSuspended`); games pass their room state, never a verdict.
   */
  readonly narration: RoomNarrationState;
  /**
   * The viewer is reading room information over the step (a game's own sheets): the step holds
   * like it does for narration until they close it. Omitted by games without such reading.
   */
  readonly isReadingRoomInformation?: boolean;
  /**
   * The room's key group (`useReadyRoomSession` `commands`). The step's answer keys are room
   * submit keys under the step action's key (`commandSubmitKey`), read from the group where they
   * are drawn; seat picking freezes while the group's work runs.
   */
  readonly commands: KeyGroup;
  /** Durable commands replayed across connections still await the server: every step key waits. */
  readonly hasPendingDurable: boolean;
  /** The game's one way from the role id the engine shows a step as to its portrait. */
  readonly resolvePortrait: (roleId: string) => RolePortraitImage;
  /** Only called with the actor's projection, never with a spectator's step. */
  readonly illustrate?: (
    step: Extract<StepPresentation, { isActor: true }>,
  ) => RoomStepHeading['illustration'];
  readonly actionDrawing?: (action: PresentedAction) => ActionDrawing | undefined;
  /** Game-level step position; engine progress counts actors, not night steps. */
  readonly progress?: NightStepProgress | null;
}

export interface StepInteraction {
  /** Undefined outside a step; null when this viewer owes no response. */
  readonly readiness: RoomActionReadiness | undefined;
  readonly message: string | null;
  readonly progress: NightStepProgress | null;
  readonly completionProgress: StepPresentation['progress'];
  /** The step's name and, for its actor, portrait: the action zone's heading. Null between steps. */
  readonly heading: RoomStepHeading | null;
  /** The step's actions as zone keys, without the seat action the seats themselves take. */
  readonly actions: readonly RoomPlayerAction[];
  readonly seatSelection: {
    readonly eligible: readonly number[];
    readonly selected: readonly number[];
    readonly unavailableReasons: Readonly<Record<number, string>>;
  } | null;
  readonly onSeatTap: (seat: number) => boolean;
  readonly cardPicker: StepCardPickerModel | null;
  /** The confirmation, selection or private notice in progress; shown in the action zone. */
  readonly interaction: RoomZoneInteraction | null;
  /** What the seats do while they take the tap directly, or why the last tapped seat did not. */
  readonly seatHint: string | null;
}

interface StepSelectionDraft {
  readonly actionKey: string | null;
  readonly seats: readonly number[];
}

const EMPTY_STEP_SELECTION_DRAFT: StepSelectionDraft = { actionKey: null, seats: [] };

const stepSelectionDraftSchema: z.ZodType<StepSelectionDraft> = z.strictObject({
  actionKey: z.string().min(1).nullable(),
  seats: z
    .array(z.number().int().nonnegative())
    .refine((seats) => new Set(seats).size === seats.length, 'duplicate seat'),
});

type SubmitSelection = (
  actionKey: string,
  selection?: Omit<StepSelection, 'actionKey'>,
) => Promise<boolean>;

/** A key that submits the step action `actionKey` (its command carries that key). */
type StepKeyPress = (
  actionKey: string,
  label: string,
  send: (actionKey: string) => Promise<unknown>,
) => KeySpec;

/** The group holds submissions and seat edits, but does not prevent opening a private view. */
function stepGate({
  narration,
  isReadingRoomInformation,
  commands,
  hasPendingDurable,
}: UseStepInteractionInput) {
  const pause: 'resume' | 'narration' | 'reading' | null = isNarrationSuspended(narration)
    ? narration.isResumeDue
      ? 'resume'
      : 'narration'
    : isReadingRoomInformation
      ? 'reading'
      : null;
  const hasPendingCommand = commands.holds('any') || hasPendingDurable;
  return {
    pause,
    isSuspended: pause !== null,
    isBlocked: pause !== null || hasPendingDurable,
    isLocked: pause !== null || hasPendingCommand,
    hasPendingCommand,
  } as const;
}

/**
 * Adapts the shared engine presentation to the room's action zone and seat board: the step's one
 * seat action is taken by the seats themselves, every other action is a zone key, and each
 * confirmation, private view and result is an interaction of the zone, never a dialog.
 */
export function useStepInteraction(input: UseStepInteractionInput): StepInteraction {
  const { presentation, draftIdentity, describeConfirmation, submit } = input;
  const { commands, hasPendingDurable, resolvePortrait, progress = null } = input;
  const { pause, isSuspended, isBlocked, isLocked, hasPendingCommand } = stepGate(input);
  const contextKey = JSON.stringify([
    draftIdentity.roomId,
    draftIdentity.userId,
    presentation?.stepId,
    presentation?.serial,
    presentation?.isActor,
    presentation?.pendingResult != null,
  ]);
  const { isCurrentPicker: isActive } = usePickerLifetime(
    presentation?.isActor && !isBlocked ? contextKey : null,
  );
  const stepKey: StepKeyPress = (actionKey, label, send) => ({
    submit: commandSubmitKey(actionKey, label, send),
    // A durable command awaiting the server was not started by this key: it holds every answer.
    disabled: hasPendingDurable,
  });
  const cardPickerState = useStepCardPickerState(contextKey);
  const selectionDraft = useStepSelectionDraft(presentation, draftIdentity);
  const soleSeatAction = findSoleSeatAction(presentation);
  const activeAction =
    soleSeatAction ?? findArmedSeatAction(presentation, selectionDraft.draft.actionKey);
  const isSeatTapDirect = soleSeatAction !== null;
  const seatPicking = useStepSeatSelection({
    contextKey,
    activeAction,
    selectionDraft,
    isSuspended,
    hasPendingCommand,
  });
  useClearStaleStepSelectionDraft(presentation, activeAction, selectionDraft);
  const submitSelection = useStepSubmission({
    presentation,
    isActive,
    submit,
  });
  const heading: RoomStepHeading | null =
    presentation === null
      ? null
      : {
          title: presentation.title,
          illustration: presentation.isActor ? input.illustrate?.(presentation) : undefined,
          portrait: presentation.isActor ? resolvePortrait(presentation.portraitRoleId) : null,
        };
  const stepTitle = heading === null ? null : heading.title;
  const portrait = heading === null ? null : heading.portrait;
  const ask = useStepAsk({
    contextKey,
    presentation,
    stepTitle,
    portrait,
    isBlocked,
    stepKey,
    describeConfirmation,
    submitSelection,
  });
  const seatInteraction = useSeatInteraction({
    contextKey,
    stepTitle,
    portrait,
    activeAction,
    isSeatTapDirect,
    selectedSeats: seatPicking.selection,
    isLocked,
    stepKey,
    describeConfirmation,
    submitSelection,
    resetSeatSelection: seatPicking.reset,
    disarm: selectionDraft.clear,
  });
  const resultNotice = useResultNotice({
    presentation,
    portrait,
    contextKey,
    stepKey,
    submitSelection,
  });
  const interaction = isSuspended ? null : (resultNotice ?? ask.interaction ?? seatInteraction);
  useStaleInteractionToast(contextKey, interaction, commands);

  const setSelectionDraft = selectionDraft.setDraft;
  const openCardPicker = cardPickerState.open;
  const requestAsk = ask.request;
  const handleActionPress = useCallback(
    (action: PresentedAction) => {
      if (!isActive()) return;
      if (action.kind === 'pickCard') openCardPicker(action.key);
      else if (action.kind === 'pickSeats') setSelectionDraft({ actionKey: action.key, seats: [] });
      else requestAsk(action);
    },
    [isActive, openCardPicker, requestAsk, setSelectionDraft],
  );
  const actions = projectActions({
    actionDrawing: input.actionDrawing,
    actions: listZoneActions(presentation, soleSeatAction),
    isSuspended,
    hasPendingDurable,
    onPress: handleActionPress,
  });
  return {
    readiness: stepReadiness({
      presentation,
      resultNotice,
      pause,
      hasPendingDurable,
      hasPendingCommand,
      interaction,
      actions,
      seats: seatPicking.model,
    }),
    message: presentation?.message ?? null,
    progress,
    completionProgress: presentation?.progress ?? null,
    heading,
    actions,
    seatSelection: seatPicking.model,
    onSeatTap: seatPicking.onSeatTap,
    cardPicker: buildCardPickerModel({
      presentation,
      portrait,
      state: cardPickerState,
      isBlocked,
      describeConfirmation,
      submitSelection,
    }),
    interaction:
      interaction === null || !heading?.illustration
        ? interaction
        : { ...interaction, illustration: heading.illustration },
    seatHint:
      soleSeatAction !== null && !isSuspended && interaction === null
        ? (heading?.illustration?.seatInstruction ??
          renderCopy(actions.length > 0 ? COPY.seatHintWithKeys : COPY.seatHint, {
            action: soleSeatAction.label,
          }))
        : null,
  };
}

function stepReadiness(input: {
  readonly presentation: StepPresentation | null;
  readonly resultNotice: RoomZoneInteraction | null;
  readonly pause: ReturnType<typeof stepGate>['pause'];
  readonly hasPendingDurable: boolean;
  readonly hasPendingCommand: boolean;
  readonly interaction: RoomZoneInteraction | null;
  readonly actions: readonly RoomPlayerAction[];
  readonly seats: StepInteraction['seatSelection'];
}): StepInteraction['readiness'] {
  const { presentation, interaction, actions, seats } = input;
  if (presentation === null) return undefined;
  if (!presentation.isActor) return null;
  if (input.resultNotice === null && presentation.actions.length === 0) return null;
  if (input.pause !== null) return input.pause;
  if (input.hasPendingDurable) return 'pending';
  if (interaction?.kind === 'confirm' && interaction.confirmKey.submit === undefined)
    return 'ready';
  if (interaction === null && actions.some((action) => action.press.kind === 'open'))
    return 'ready';
  if (input.hasPendingCommand) return 'busy';
  if (interaction !== null || (seats !== null && seats.eligible.length > 0)) return 'ready';
  return 'disabled';
}

function isAvailable(action: PresentedAction): boolean {
  return action.availability.kind !== 'unavailable';
}

function listSeatActions(presentation: StepPresentation | null): readonly SeatAction[] {
  if (presentation === null || presentation.pendingResult !== null) return [];
  return presentation.actions.filter((action): action is SeatAction => action.kind === 'pickSeats');
}

/** The step's only seat action, which the seats take without being asked for first. */
function findSoleSeatAction(presentation: StepPresentation | null): SeatAction | null {
  const [only, ...rest] = listSeatActions(presentation);
  return only !== undefined && rest.length === 0 && isAvailable(only) ? only : null;
}

/** One of several seat actions, entered through its zone key. */
function findArmedSeatAction(
  presentation: StepPresentation | null,
  actionKey: string | null,
): SeatAction | null {
  if (actionKey === null) return null;
  return (
    listSeatActions(presentation).find(
      (action) => action.key === actionKey && isAvailable(action),
    ) ?? null
  );
}

/** The actions that stand in the zone as keys. */
function listZoneActions(
  presentation: StepPresentation | null,
  soleSeatAction: SeatAction | null,
): readonly PresentedAction[] {
  if (presentation === null || presentation.pendingResult !== null) return [];
  return presentation.actions.filter((action) => action.key !== soleSeatAction?.key);
}

interface StepAsk {
  readonly contextKey: string;
  readonly key: string;
  readonly kind: AskedAction['kind'];
  readonly stage: 'confirm' | 'viewing';
}

/** Confirmation of an action without a target, and the ask-then-show flow of a private view. */
function useStepAsk(input: {
  readonly contextKey: string;
  readonly presentation: StepPresentation | null;
  readonly stepTitle: string | null;
  readonly portrait: RolePortraitImage | null;
  readonly isBlocked: boolean;
  readonly stepKey: StepKeyPress;
  readonly describeConfirmation: UseStepInteractionInput['describeConfirmation'];
  readonly submitSelection: SubmitSelection;
}): {
  readonly interaction: RoomZoneInteraction | null;
  readonly request: (action: AskedAction) => void;
} {
  const { contextKey, stepTitle, portrait, isBlocked, stepKey, describeConfirmation } = input;
  const { submitSelection } = input;
  const [ask, setAsk] = useState<StepAsk | null>(null);
  const action = input.presentation?.actions.find(
    (candidate): candidate is AskedAction =>
      ask !== null &&
      candidate.key === ask.key &&
      candidate.kind === ask.kind &&
      isAvailable(candidate),
  );
  const current = ask !== null && action && ask.contextKey === contextKey ? ask : null;
  const { openingKey, isCurrentPicker } = usePickerLifetime(
    current === null || isBlocked ? null : JSON.stringify([contextKey, current.key, current.stage]),
  );
  if (ask !== null && current === null) setAsk(null);
  // Its zone key is an open key: the question it opens is answered by a room submit key.
  const request = useCallback(
    (action: AskedAction) => {
      if (action.kind === 'view' && action.content === null) {
        throw new Error(`[FAIL-FAST] View card ${action.key} was pressed without content`);
      }
      setAsk({ contextKey, key: action.key, kind: action.kind, stage: 'confirm' });
    },
    [contextKey],
  );
  if (current === null || !action) return { interaction: null, request };
  const { stage } = current;
  const clear = () => setAsk((latest) => (latest === current ? null : latest));
  const answerKey = stepKey(action.key, action.label, async (actionKey) => {
    if (!isCurrentPicker()) return;
    await submitSelection(actionKey).then(clear, () => {
      // Undelivered: the submission presented and logged it (toastAndRethrow); the question stays
      // for a retry.
    });
  });
  if (action.kind === 'view' && stage === 'viewing') {
    if (action.content === null) {
      throw new Error(`[FAIL-FAST] View card ${action.key} lost its content while open`);
    }
    return {
      request,
      interaction: {
        kind: 'notice',
        portrait,
        isResult: false,
        title: action.content.title,
        text: action.content.text,
        recognition: action.content.recognition,
        abilityAvailable: action.content.abilityAvailable,
        acknowledgeKey: answerKey,
      },
    };
  }
  if (action.kind === 'view') {
    return {
      request,
      interaction: {
        kind: 'confirm',
        openingKey: `ask:${openingKey}`,
        portrait,
        context: stepTitle,
        title: action.label.endsWith('？') ? action.label : `${action.label}？`,
        body: null,
        tone: 'default',
        confirmLabel: COPY.view,
        // Showing the view sends nothing: an open key, unavailable only while narration plays or
        // a durable command awaits the server.
        confirmKey: {
          disabled: isBlocked,
          onClick: () => {
            if (isCurrentPicker()) setAsk({ ...current, stage: 'viewing' });
          },
        },
        onCancel: clear,
      },
    };
  }
  const described = describeConfirmation({ actionKey: action.key });
  return {
    request,
    interaction: {
      kind: 'confirm',
      openingKey: `ask:${openingKey}`,
      portrait,
      context: stepTitle,
      title: described.title,
      body: described.body,
      tone: described.tone,
      confirmLabel: described.tone === 'danger' ? action.label : COPY.confirm,
      confirmKey: answerKey,
      onCancel: clear,
    },
  };
}

/**
 * The seat action's interaction, derived from the picked seats so a reload restores it: full
 * picks ask for confirmation at once, a variable pick shows its count and its own confirm key.
 */
function useSeatInteraction(input: {
  readonly contextKey: string;
  readonly stepTitle: string | null;
  readonly portrait: RolePortraitImage | null;
  readonly activeAction: SeatAction | null;
  readonly isSeatTapDirect: boolean;
  readonly selectedSeats: readonly number[];
  readonly isLocked: boolean;
  readonly stepKey: StepKeyPress;
  readonly describeConfirmation: UseStepInteractionInput['describeConfirmation'];
  readonly submitSelection: SubmitSelection;
  readonly resetSeatSelection: () => void;
  readonly disarm: () => void;
}): RoomZoneInteraction | null {
  const { contextKey, activeAction, selectedSeats, resetSeatSelection, submitSelection } = input;
  const [confirmRequest, setConfirmRequest] = useState<string | null>(null);
  const requestKey =
    activeAction === null ? null : JSON.stringify([contextKey, activeAction.key, selectedSeats]);
  if (confirmRequest !== null && confirmRequest !== requestKey) setConfirmRequest(null);
  const { openingKey, isCurrentPicker } = usePickerLifetime(requestKey);
  if (activeAction === null) return null;
  const count = selectedSeats.length;
  const confirmLabel = renderCopy(COPY.confirmAction, { action: activeAction.label });
  const isFull = activeAction.max > 0 && count === activeAction.max;
  if (isFull || (confirmRequest === requestKey && count >= activeAction.min)) {
    const described = input.describeConfirmation({
      actionKey: activeAction.key,
      seats: selectedSeats,
    });
    return {
      kind: 'confirm',
      openingKey: `seats:${openingKey}`,
      portrait: input.portrait,
      context: input.stepTitle,
      title: described.title,
      body: described.body,
      tone: described.tone,
      confirmLabel: described.tone === 'danger' ? activeAction.label : confirmLabel,
      confirmKey: input.stepKey(activeAction.key, activeAction.label, async (actionKey) => {
        if (!isCurrentPicker()) return;
        await submitSelection(actionKey, { seats: selectedSeats }).then(
          (accepted) => {
            if (!isCurrentPicker()) return;
            if (accepted) input.disarm();
            else resetSeatSelection();
            setConfirmRequest(null);
          },
          () => {
            // Undelivered: the submission presented and logged it (toastAndRethrow); the
            // question stays for a retry.
          },
        );
      }),
      onCancel: () => {
        if (!isCurrentPicker()) return;
        setConfirmRequest(null);
        resetSeatSelection();
      },
    };
  }
  // Seats that take the tap directly leave the step's other keys in view until a seat is picked.
  if (input.isSeatTapDirect && (activeAction.max === 1 || count === 0)) return null;
  return {
    kind: 'selecting',
    portrait: input.portrait,
    context: input.stepTitle,
    title:
      activeAction.max === 1
        ? renderCopy(COPY.seatHint, { action: activeAction.label })
        : renderCopy(COPY.selecting, { count, max: activeAction.max }),
    confirmLabel,
    canConfirm: !input.isLocked && count >= activeAction.min,
    onConfirm: () => {
      if (isCurrentPicker()) setConfirmRequest(requestKey);
    },
    onCancel: input.isSeatTapDirect ? resetSeatSelection : input.disarm,
  };
}

/** The result a submitted action returned, shown until the viewer acknowledges it. */
function useResultNotice(input: {
  readonly presentation: StepPresentation | null;
  readonly portrait: RolePortraitImage | null;
  readonly contextKey: string;
  readonly stepKey: StepKeyPress;
  readonly submitSelection: SubmitSelection;
}): RoomZoneInteraction | null {
  const { presentation, portrait, contextKey, stepKey, submitSelection } = input;
  // The result the server accepted an acknowledgement of: hidden until the next snapshot drops it.
  const [acknowledgedKey, setAcknowledgedKey] = useState<string | null>(null);
  const result = presentation?.pendingResult ?? null;
  const resultKey = result === null ? null : `${contextKey}:${result.title}:${result.text}`;
  if (acknowledgedKey !== null && acknowledgedKey !== resultKey) setAcknowledgedKey(null);
  if (result === null || resultKey === null) return null;
  if (acknowledgedKey === resultKey) return null;
  return {
    kind: 'notice',
    portrait,
    isResult: true,
    title: result.title,
    text: result.text,
    verdict: result.verdict,
    acknowledgeKey: stepKey(STEP_RESULT_ACK_ACTION_KEY, result.title, (actionKey) =>
      submitSelection(actionKey).then(
        (accepted) => {
          if (accepted) setAcknowledgedKey(resultKey);
        },
        () => {
          // Undelivered: the submission presented and logged it (toastAndRethrow); the notice
          // stays for a retry.
        },
      ),
    ),
  };
}

/** Tells the viewer once when the step moved on under an unanswered question. */
function useStaleInteractionToast(
  contextKey: string,
  interaction: RoomZoneInteraction | null,
  commands: KeyGroup,
): void {
  // A question whose answer is on its way is answered, not open.
  const answer = interaction?.kind === 'confirm' ? interaction.confirmKey.submit : undefined;
  const isQuestionOpen =
    interaction?.kind === 'confirm' && (answer === undefined || !commands.lookOf(answer.key).busy);
  const openContext = useRef<string | null>(null);
  useEffect(() => {
    if (openContext.current !== null && openContext.current !== contextKey) {
      // A toast, not a dialog: the step usually changes just as the next narration starts.
      toast.error(STEP_STALE_MESSAGE);
    }
    openContext.current = isQuestionOpen ? contextKey : null;
  }, [contextKey, isQuestionOpen]);
}

interface StepCardPickerState {
  readonly isCurrentPicker: () => boolean;
  readonly actionKey: string | null;
  readonly cardIndex: number | null;
  readonly open: (actionKey: string) => void;
  readonly select: (cardIndex: number) => void;
  readonly close: () => void;
}

function useStepCardPickerState(contextKey: string): StepCardPickerState {
  const [selection, setSelection] = useState<{
    readonly contextKey: string;
    readonly actionKey: string;
    readonly cardIndex: number | null;
  } | null>(null);
  if (selection !== null && selection.contextKey !== contextKey) setSelection(null);
  const current = selection?.contextKey === contextKey ? selection : null;
  const { isCurrentPicker } = usePickerLifetime(
    current ? JSON.stringify([contextKey, current.actionKey]) : null,
  );
  const open = useCallback(
    (actionKey: string) => setSelection({ contextKey, actionKey, cardIndex: null }),
    [contextKey],
  );
  const select = useCallback(
    (cardIndex: number) => {
      if (isCurrentPicker())
        setSelection((latest) => (latest === null ? null : { ...latest, cardIndex }));
    },
    [isCurrentPicker],
  );
  const close = useCallback(() => {
    if (isCurrentPicker()) setSelection(null);
  }, [isCurrentPicker]);
  return {
    actionKey: current?.actionKey ?? null,
    cardIndex: current?.cardIndex ?? null,
    open,
    select,
    close,
    isCurrentPicker,
  };
}

function buildCardPickerModel(input: {
  readonly presentation: StepPresentation | null;
  readonly portrait: RolePortraitImage | null;
  readonly state: StepCardPickerState;
  readonly isBlocked: boolean;
  readonly describeConfirmation: UseStepInteractionInput['describeConfirmation'];
  readonly submitSelection: SubmitSelection;
}): StepCardPickerModel | null {
  const { presentation, state, submitSelection } = input;
  const action =
    presentation?.actions.find(
      (candidate): candidate is CardAction =>
        candidate.kind === 'pickCard' && candidate.key === state.actionKey,
    ) ?? null;
  if (action === null) return null;
  if (input.portrait === null) {
    throw new Error(
      `[FAIL-FAST] Card action ${action.key} is open for a viewer who is not its actor`,
    );
  }
  const { cardIndex } = state;
  const described =
    cardIndex === null ? null : input.describeConfirmation({ actionKey: action.key, cardIndex });
  return {
    title: action.label,
    portrait: input.portrait,
    hint: action.hint,
    cards: action.cards,
    selectedIndex: cardIndex,
    onSelect: state.select,
    onClose: state.close,
    isBlocked: input.isBlocked,
    confirm:
      described === null || cardIndex === null
        ? null
        : {
            label: renderCopy(COPY.confirmAction, { action: action.label }),
            note:
              described.body === null ? described.title : `${described.title} ${described.body}`,
            // An undelivered command rejects after presenting its failure: the sheet stays open
            // and the room's group logs the rejection.
            submit: commandSubmitKey(action.key, action.label, async (actionKey) => {
              if (!state.isCurrentPicker()) return;
              if (await submitSelection(actionKey, { cardIndex })) state.close();
            }),
          },
  };
}

function useStepSubmission(input: {
  readonly presentation: StepPresentation | null;
  readonly isActive: () => boolean;
  readonly submit: (submission: StepSubmission) => Promise<boolean>;
}): SubmitSelection {
  const { presentation, submit, isActive } = input;
  return useCallback(
    async (actionKey, selection = {}) => {
      // Every caller is a step key, held while narration plays or any command is in flight, and
      // shown only while a step is presented.
      if (presentation === null) {
        throw new Error(`[FAIL-FAST] Step action ${actionKey} submitted with no step presented`);
      }
      if (!isActive()) return false;
      return submit({
        stepId: presentation.stepId,
        serial: presentation.serial,
        actionKey,
        ...selection,
      });
    },
    [presentation, submit, isActive],
  );
}

function useStepSelectionDraft(
  presentation: StepPresentation | null,
  draftIdentity: StepDraftIdentity,
): ScopedDraft<StepSelectionDraft> {
  const scope = useMemo(
    () => ({
      stepId: presentation?.stepId ?? 'inactive',
      serial: presentation?.serial ?? -1,
      userId: draftIdentity.userId,
      roomId: draftIdentity.roomId,
    }),
    [draftIdentity.roomId, draftIdentity.userId, presentation?.serial, presentation?.stepId],
  );
  return useScopedDraft({
    namespace: 'step-action-selection',
    userId: draftIdentity.userId,
    roomId: draftIdentity.roomId,
    scope,
    initial: EMPTY_STEP_SELECTION_DRAFT,
    schema: stepSelectionDraftSchema,
  });
}

function useClearStaleStepSelectionDraft(
  presentation: StepPresentation | null,
  activeAction: SeatAction | null,
  selectionDraft: ScopedDraft<StepSelectionDraft>,
): void {
  const selectionActionKey = selectionDraft.draft.actionKey;
  const clearSelectionDraft = selectionDraft.clear;
  const isStale =
    presentation !== null &&
    selectionActionKey !== null &&
    activeAction?.key !== selectionActionKey;
  useEffect(() => {
    if (isStale) clearSelectionDraft();
  }, [clearSelectionDraft, isStale]);
}

function useStepSeatSelection(input: {
  readonly contextKey: string;
  readonly activeAction: SeatAction | null;
  readonly selectionDraft: ScopedDraft<StepSelectionDraft>;
  readonly isSuspended: boolean;
  readonly hasPendingCommand: boolean;
}) {
  const { contextKey, activeAction, selectionDraft, isSuspended, hasPendingCommand } = input;
  const picking = useSeatPicking({
    active: activeAction !== null && !isSuspended && !hasPendingCommand,
    mode: activeAction?.max === 1 ? 'replace' : 'toggle',
    eligibleSeats:
      activeAction?.seats
        .filter((option) => option.unavailableReason === null)
        .map((option) => option.seat) ?? [],
    maxSize: activeAction?.max,
    ineligibleTap: 'swallow',
    anchorKey: activeAction === null ? null : `${contextKey}:${activeAction.key}`,
    storage: {
      kind: 'room',
      selection:
        selectionDraft.draft.actionKey === activeAction?.key ? selectionDraft.draft.seats : [],
      onSelectionChange: (seats) =>
        activeAction === null
          ? undefined
          : selectionDraft.setDraft({ actionKey: activeAction.key, seats }),
    },
  });
  const selectedSeats = picking.selection;
  const handlePickingSeatTap = picking.handleSeatTap;
  const setSelectionDraft = selectionDraft.setDraft;
  const clearSelectionDraft = selectionDraft.clear;
  const model = useMemo(() => {
    if (activeAction === null) return null;
    return {
      eligible: activeAction.seats
        .filter((option) => option.unavailableReason === null)
        .map((option) => option.seat),
      selected: selectedSeats,
      unavailableReasons: Object.fromEntries(
        activeAction.seats.flatMap((option) =>
          option.unavailableReason === null ? [] : [[option.seat, option.unavailableReason]],
        ),
      ),
    };
  }, [activeAction, selectedSeats]);
  const onSeatTap = useCallback(
    (seat: number): boolean => {
      if (model === null || activeAction === null) return false;
      if (isSuspended || hasPendingCommand) {
        showNoticeToast(
          COPY.actionUnavailable,
          isSuspended ? AUDIO_WAITING_LABEL : COMMAND_IN_FLIGHT_REASON,
        );
        return true;
      }
      const reason = model.unavailableReasons[seat];
      if (reason !== undefined) {
        showNoticeToast(COPY.seatUnavailable, reason);
        return true;
      }
      return handlePickingSeatTap(seat);
    },
    [activeAction, handlePickingSeatTap, hasPendingCommand, isSuspended, model],
  );
  const reset = useCallback(() => {
    if (activeAction === null) {
      clearSelectionDraft();
      return;
    }
    setSelectionDraft({ actionKey: activeAction.key, seats: [] });
  }, [activeAction, clearSelectionDraft, setSelectionDraft]);
  return { ...picking, model, onSeatTap, reset };
}

/** A step action's declared stance is what the zone weighs it by (the engine decides, not a key). */
const STANDING_OF_STANCE = {
  commit: 'awaited',
  decline: 'decline',
} as const satisfies Record<PresentedAction['stance'], RoomPlayerAction['standing']>;

/**
 * A step key opens its question, picker or seat selection and submits nothing: an open key. The
 * command that answers it is the answer key's (a room submit key under the step action's key). A
 * key is blocked only for the step's own reasons: narration plays (音频播报中), a durable command
 * still awaits the server, or the engine marks the action unavailable.
 */
function projectActions(input: {
  readonly actionDrawing: UseStepInteractionInput['actionDrawing'];
  readonly actions: readonly PresentedAction[];
  readonly isSuspended: boolean;
  readonly hasPendingDurable: boolean;
  readonly onPress: (action: PresentedAction) => void;
}): readonly RoomPlayerAction[] {
  return input.actions.map((action) => {
    const unavailableReason =
      action.availability.kind === 'unavailable' ? action.availability.reason : null;
    const reason = input.isSuspended
      ? AUDIO_WAITING_LABEL
      : input.hasPendingDurable
        ? COMMAND_IN_FLIGHT_REASON
        : unavailableReason;
    return {
      key: action.key,
      label: action.label,
      audience: 'participant',
      category: 'player',
      icon: getActionIcon(action),
      drawing: input.actionDrawing?.(action),
      opensDialog: action.kind === 'pickCard',
      standing: STANDING_OF_STANCE[action.stance],
      testID: TESTIDS.stepInteractionButton(action.key),
      press:
        reason === null
          ? { kind: 'open', onPress: () => input.onPress(action) }
          : { kind: 'blocked', reason },
    };
  });
}

function getActionIcon(action: PresentedAction): RoomPlayerAction['icon'] {
  if (action.kind === 'view') return 'eye-outline';
  if (action.kind === 'pickCard') return 'albums-outline';
  if (action.kind === 'direct') return 'checkmark-circle-outline';
  return 'hand-left-outline';
}
