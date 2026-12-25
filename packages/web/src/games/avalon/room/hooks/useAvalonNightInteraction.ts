import type {
  AvalonPublicCommand,
  AvalonView,
  AvalonViewModel,
} from '@game-judge/game-engine/games/avalon/public';

import type { ReadyRoomSession } from '@/features/room/controllers/useReadyRoomSession';
import {
  type StepInteraction,
  useStepInteraction,
  type UseStepInteractionInput,
} from '@/features/room/steps/useStepInteraction';
import { getRolePortrait } from '@/games/avalon/assets/roleAvatars';

const NIGHT_SUBMIT_LABEL = '查看夜间信息';

/**
 * Connect the shared step controls to the Avalon night and its authoritative command.
 * Narration holds the view keys through the shared playback lock until its line has played.
 */
export function useAvalonNightInteraction(input: {
  readonly state: AvalonView;
  readonly viewModel: AvalonViewModel | null;
  readonly userId: string;
  readonly roomId: string;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly submit: ReadyRoomSession<AvalonView, AvalonPublicCommand>['submit'];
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
    illustrate: ({ stepId }) => ({ drawing: 'eye', uncertainPair: stepId === 'percivalReveal' }),
    describeConfirmation: () => {
      throw new Error('[FAIL-FAST] Avalon night only has view actions');
    },
    submit: (submission) =>
      input.submit(
        NIGHT_SUBMIT_LABEL,
        { type: 'avalon.step.submit', gameSequence: state.gameSequence, submission },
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
