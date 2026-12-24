import {
  describeWerewolfViewConfirmation,
  isNightStepId,
  type NightStepId,
  type WerewolfView,
  type WerewolfViewModel,
} from '@game-judge/game-engine/games/werewolf/public';
import { defineCopy } from '@game-judge/game-engine/platform/steps';

import type { ActionDrawing } from '@/components/ActionArt';
import { formatStepCompletion } from '@/features/room/steps/formatStepCompletion';
import {
  useStepInteraction,
  type UseStepInteractionInput,
} from '@/features/room/steps/useStepInteraction';
import { getRolePortrait } from '@/games/werewolf/assets/roleAvatars';
import type { WerewolfSubmit } from '@/games/werewolf/model/WerewolfRoomSession';

import { deriveWerewolfBottomProgress } from '../werewolfRoomAdapter';

const COPY = defineCopy({
  action: '操作',
  attacked: '今晚遇袭',
  faction: '点座位查验阵营',
  identity: '点座位查验身份',
  poison: '点座位选择毒杀目标',
});

const STEP_ART: Record<NightStepId, ActionDrawing> = {
  thiefChoose: 'cards',
  treasureMasterChoose: 'cards',
  cupidChooseLovers: 'heart',
  cupidLoversReveal: 'heart',
  magicianSwap: 'cards',
  slackerChooseIdol: 'seal',
  wildChildChooseIdol: 'vines',
  shadowChooseMimic: 'mask',
  avengerConfirm: 'sword',
  eclipseWolfQueenShelter: 'moon',
  nightmareBlock: 'lock',
  dreamcatcherDream: 'moon',
  guardProtect: 'shield',
  silenceElderSilence: 'hush',
  votebanElderBan: 'ballot',
  crowCurse: 'raven',
  wolfGirlConfess: 'heart',
  wolfKill: 'claw',
  scarletWolfKingMark: 'target',
  seedWolfInfect: 'vines',
  wolfQueenCharm: 'heart',
  hiddenWolfReveal: 'eye',
  witchAction: 'poison',
  poisonerPoison: 'poison',
  hunterConfirm: 'weapon',
  darkWolfKingConfirm: 'weapon',
  wolfRobotLearn: 'robot',
  seerCheck: 'orb',
  mirrorSeerCheck: 'orb',
  drunkSeerCheck: 'orb',
  wolfWitchCheck: 'lens',
  gargoyleCheck: 'lens',
  pureWhiteCheck: 'eye',
  psychicCheck: 'lens',
  awakenedGargoyleConvert: 'mask',
  piperHypnotize: 'flute',
  piperHypnotizedReveal: 'flute',
  awakenedGargoyleConvertReveal: 'mask',
  seedWolfInfectReveal: 'vines',
  wolfGirlConfessReveal: 'heart',
};

/** Connect the shared step controls to the current room and its authoritative command. */
export function useWerewolfNightInteraction(input: {
  readonly state: WerewolfView;
  readonly viewModel: WerewolfViewModel;
  readonly userId: string;
  readonly roomId: string;
  readonly effectiveSeat: number | null;
  readonly controlledSeat: number | null;
  readonly submit: WerewolfSubmit;
  readonly narration: UseStepInteractionInput['narration'];
  readonly isReadingRoomInformation: boolean;
  readonly commands: UseStepInteractionInput['commands'];
  readonly connection: UseStepInteractionInput['connection'];
}) {
  const { state, viewModel, effectiveSeat } = input;
  const interaction = useStepInteraction({
    presentation: viewModel.step,
    draftIdentity: {
      userId: input.userId,
      roomId: `${input.roomId}:${state.gameSequence}:${effectiveSeat ?? 'spectator'}`,
    },
    resolvePortrait: getRolePortrait,
    illustrate: ({ stepId, actions }) => {
      if (!isNightStepId(stepId)) throw new Error(`[FAIL-FAST] Unknown night step: ${stepId}`);
      const antidote = actions.find(
        (action) => action.kind === 'direct' && action.key === 'antidote',
      );
      const target = antidote?.kind === 'direct' ? antidote.targetSeat : undefined;
      return {
        drawing: STEP_ART[stepId],
        subject: target === undefined ? undefined : { seat: target, label: COPY.attacked },
        seatInstruction: SEAT_GUIDES[stepId],
      };
    },
    actionDrawing: (action) =>
      action.key === 'antidote' ? 'antidote' : action.key === 'poison' ? 'poison' : undefined,
    describeConfirmation: (selection) => {
      if (effectiveSeat === null) throw new Error('[FAIL-FAST] Step confirmation without a seat');
      return describeWerewolfViewConfirmation(viewModel.step, selection);
    },
    submit: (submission) =>
      input.submit(
        COPY.action,
        { type: 'werewolf.step.submit', gameSequence: state.gameSequence, submission },
        {
          controlledSeat: input.controlledSeat,
          ...(viewModel.stepProgressKind === 'vote' ? {} : { durable: true }),
          actionKey: submission.actionKey,
          transportFailure: 'toastAndRethrow',
        },
      ),
    narration: input.narration,
    isReadingRoomInformation: input.isReadingRoomInformation,
    commands: input.commands,
    connection: input.connection,
    progress: deriveWerewolfBottomProgress(state),
  });
  const isStepActor = viewModel.step?.isActor === true;
  const voteDeadlineAt =
    viewModel.step?.isActor && viewModel.stepProgressKind === 'vote'
      ? viewModel.step.deadlineMs
      : null;
  const completionMessage = formatStepCompletion({
    isActor: isStepActor,
    voteDeadlineAt,
    progressKind: viewModel.stepProgressKind,
    progress: interaction.completionProgress,
  });
  return {
    interaction,
    voteDeadlineAt,
    isStepActor,
    actionMessage:
      [interaction.message, completionMessage].filter((part) => part !== null).join(' ') || null,
    nightStatusLine: completionMessage,
  };
}

const SEAT_GUIDES: Partial<Record<NightStepId, string>> = defineCopy({
  seerCheck: COPY.faction,
  mirrorSeerCheck: COPY.faction,
  drunkSeerCheck: COPY.faction,
  witchAction: COPY.poison,
  poisonerPoison: COPY.poison,
  wolfKill: '点座位选择袭击目标',
  guardProtect: '点座位选择守护对象',
  psychicCheck: '点座位通灵，查验身份',
  wolfWitchCheck: COPY.identity,
  gargoyleCheck: COPY.identity,
  pureWhiteCheck: COPY.identity,
});
