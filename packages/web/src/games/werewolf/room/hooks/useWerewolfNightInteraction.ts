import {
  describeWerewolfStepConfirmation,
  type GameState,
  type WerewolfViewModel,
} from '@game-judge/game-engine/games/werewolf/public';
import { defineCopy } from '@game-judge/game-engine/platform/steps';

import {
  formatStepCompletion,
  resolveStepSettleCountdown,
} from '@/features/room/steps/formatStepCompletion';
import {
  useStepInteraction,
  type UseStepInteractionInput,
} from '@/features/room/steps/useStepInteraction';
import { getRolePortrait } from '@/games/werewolf/assets/roleAvatars';
import type { WerewolfSubmit } from '@/games/werewolf/model/WerewolfRoomSession';

import { deriveWerewolfBottomProgress } from '../werewolfRoomAdapter';

const COPY = defineCopy({ action: '操作' });

/** Connect the shared step controls to the current room and its authoritative command. */
export function useWerewolfNightInteraction(input: {
  readonly state: GameState;
  readonly viewModel: WerewolfViewModel;
  readonly userId: string;
  readonly roomId: string;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly submit: WerewolfSubmit;
  readonly narration: UseStepInteractionInput['narration'];
  readonly isReadingRoomInformation: boolean;
  readonly commands: UseStepInteractionInput['commands'];
  readonly hasPendingDurable: boolean;
}) {
  const { state, viewModel, effectiveSeat } = input;
  const interaction = useStepInteraction({
    presentation: viewModel.step,
    draftIdentity: {
      userId: input.userId,
      roomId: `${input.roomId}:${state.gameSequence}:${effectiveSeat ?? 'spectator'}`,
    },
    resolvePortrait: getRolePortrait,
    describeConfirmation: (selection) => {
      if (effectiveSeat === null) throw new Error('[FAIL-FAST] Step confirmation without a seat');
      return describeWerewolfStepConfirmation(state, effectiveSeat, selection);
    },
    submit: (submission) =>
      input.submit(
        COPY.action,
        { type: 'werewolf.step.submit', gameSequence: state.gameSequence, submission },
        {
          controlledSeat: input.controlledSeat,
          durable: true,
          actionKey: submission.actionKey,
          transportFailure: 'toastAndRethrow',
        },
      ),
    narration: input.narration,
    isReadingRoomInformation: input.isReadingRoomInformation,
    commands: input.commands,
    hasPendingDurable: input.hasPendingDurable,
    progress: deriveWerewolfBottomProgress(state),
  });
  const isStepActor = viewModel.step?.isActor === true;
  const completionMessage = formatStepCompletion({
    isActor: isStepActor,
    progressKind: viewModel.stepProgressKind,
    progress: interaction.completionProgress,
  });
  return {
    interaction,
    isStepActor,
    /** The wolf vote's armed settle countdown, drawn beside the vote keys. */
    settleCountdown: resolveStepSettleCountdown({
      isActor: isStepActor,
      progressKind: viewModel.stepProgressKind,
      deadlineMs: viewModel.step?.deadlineMs ?? null,
    }),
    actionMessage:
      [interaction.message, completionMessage].filter((part) => part !== null).join(' ') || null,
    nightStatusLine: completionMessage,
  };
}
