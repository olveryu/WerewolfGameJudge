import type {
  SecrethitlerPublicCommand,
  SecrethitlerView,
  SecrethitlerViewModel,
} from '@game-judge/game-engine/games/secrethitler/public';

import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import {
  type StepInteraction,
  useStepInteraction,
  type UseStepInteractionInput,
} from '@/features/room/steps/useStepInteraction';
import { getRolePortrait } from '@/games/secrethitler/assets/roleAvatars';

const NIGHT_SUBMIT_LABEL = '查看夜间信息';

/** Connects Secret Hitler's first-night reveal to the shared step controls. */
export function useSecrethitlerNightInteraction(input: {
  readonly state: SecrethitlerView;
  readonly viewModel: SecrethitlerViewModel | null;
  readonly userId: string;
  readonly roomId: string;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly submit: ReadyRoomSession<SecrethitlerView, SecrethitlerPublicCommand>['submit'];
  readonly narration: UseStepInteractionInput['narration'];
  readonly isReadingRoomInformation?: boolean;
  readonly commands: UseStepInteractionInput['commands'];
  readonly connection: UseStepInteractionInput['connection'];
}): StepInteraction {
  const { state, effectiveSeat } = input;
  return useStepInteraction({
    presentation: input.viewModel?.step ?? null,
    draftIdentity: {
      userId: input.userId,
      roomId: `${input.roomId}:${state.gameSequence}:${effectiveSeat ?? 'spectator'}`,
    },
    resolvePortrait: getRolePortrait,
    illustrate: () => ({ drawing: 'lens' }),
    describeConfirmation: () => {
      throw new Error('[FAIL-FAST] Secret Hitler night has only a view action');
    },
    submit: (submission) =>
      input.submit(
        NIGHT_SUBMIT_LABEL,
        { type: 'secrethitler.step.submit', gameSequence: state.gameSequence, submission },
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
    connection: input.connection,
  });
}
