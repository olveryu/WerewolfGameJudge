import {
  describeWerewolfViewConfirmation,
  isNightStepId,
  type NightStepId,
  type WerewolfView,
  type WerewolfViewModel,
} from '@game-judge/game-engine/games/werewolf/public';
import { defineCopy, renderCopy } from '@game-judge/game-engine/platform/steps';

import { formatStepCompletion } from '@/features/room/steps/formatStepCompletion';
import {
  useStepInteraction,
  type UseStepInteractionInput,
} from '@/features/room/steps/useStepInteraction';
import { getRolePortrait } from '@/games/werewolf/assets/roleAvatars';
import type { WerewolfSubmit } from '@/games/werewolf/model/WerewolfRoomSession';

import { nightStepArt } from '../../nightStepArt';
import { deriveWerewolfBottomProgress } from '../werewolfRoomAdapter';

const COPY = defineCopy({
  action: '操作',
  attacked: '今晚遇袭',
  cannotSaveSelf: '本局不可自救',
  chooseSeat: '点选座位{action}',
  chooseSecondLover: '再选一名玩家，可选自己',
  chooseOtherLover: '再选一名其他玩家，再点已选座位可取消',
  faction: '点选座位查验阵营',
  identity: '点选座位查验身份',
  poison: '点选座位选择毒杀目标',
  usePotion: '用药',
});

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
    resolvePortrait: (roleId) =>
      viewModel.step && nightStepArt(viewModel.step.stepId).sharedReveal
        ? null
        : getRolePortrait(roleId),
    illustrate: ({ stepId }) => ({ drawing: nightStepArt(stepId).drawing }),
    guidance: ({ stepId, actions, actionHints }) => {
      if (!isNightStepId(stepId)) throw new Error(`[FAIL-FAST] Unknown night step: ${stepId}`);
      const antidote = actions.find(
        (action) => action.kind === 'direct' && action.key === 'antidote',
      );
      const target = antidote?.kind === 'direct' ? antidote.targetSeat : undefined;
      const pick = actions.find((action) => action.kind === 'pickSeats');
      const restriction =
        pick?.availability.kind === 'unavailable' ? pick.availability.reason : null;
      return {
        detail: restriction ?? (target === undefined ? actionHints?.join('。') : undefined),
        subject:
          target === undefined
            ? undefined
            : {
                seat: target,
                label: COPY.attacked,
                drawing: 'claw',
                reason:
                  antidote?.availability.kind === 'unavailable'
                    ? target === effectiveSeat && !restriction
                      ? COPY.cannotSaveSelf
                      : antidote.availability.reason
                    : undefined,
              },
        seatInstruction:
          SEAT_GUIDES[stepId] ?? (pick && renderCopy(COPY.chooseSeat, { action: pick.label })),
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
  const step = viewModel.step;
  const active = interaction.interaction;
  const selection = interaction.seatSelection;
  const choosingSecondLover =
    step?.stepId === 'cupidChooseLovers' && selection?.selected.length === 1;
  const canAddSelf =
    choosingSecondLover &&
    effectiveSeat !== null &&
    selection.eligible.includes(effectiveSeat) &&
    !selection.selected.includes(effectiveSeat);
  const voteDeadlineAt =
    viewModel.step?.isActor && viewModel.stepProgressKind === 'vote'
      ? viewModel.step.deadlineMs
      : null;
  const completion = formatStepCompletion({
    isActor: isStepActor,
    voteDeadlineAt,
    progressKind: viewModel.stepProgressKind,
    progress: interaction.completionProgress,
  });
  const completionMessage = completion
    ? `${completion.label} ${completion.current} / ${completion.total} ${completion.unit}`
    : null;
  return {
    interaction: {
      ...interaction,
      heading:
        interaction.heading && step?.stepId === 'witchAction'
          ? { ...interaction.heading, title: COPY.usePotion }
          : interaction.heading,
      interaction:
        active?.kind === 'confirm'
          ? {
              ...active,
              context: null,
              body: active.body ?? (step?.actionHints?.join('。') || null),
            }
          : active?.kind === 'selecting' && choosingSecondLover && !active.canConfirm
            ? {
                ...active,
                seatInstruction: canAddSelf ? COPY.chooseSecondLover : COPY.chooseOtherLover,
              }
            : active,
    },
    voteDeadlineAt,
    isStepActor,
    actionMessage:
      [interaction.message, completionMessage].filter((part) => part !== null).join(' ') || null,
    nightStatusLine: completionMessage,
    completion,
  };
}

const SEAT_GUIDES: Partial<Record<NightStepId, string>> = defineCopy({
  cupidChooseLovers: '点两个座位连接情侣，可选自己',
  magicianSwap: '点两个座位交换',
  piperHypnotize: '点 1–2 个座位催眠',
  awakenedGargoyleConvert: '点选座位转化与狼人阵营相邻的神民',
  seerCheck: COPY.faction,
  mirrorSeerCheck: COPY.faction,
  drunkSeerCheck: COPY.faction,
  witchAction: '点选座位使用毒药',
  poisonerPoison: COPY.poison,
  wolfKill: '点选座位选择袭击目标',
  guardProtect: '点选座位选择守护对象',
  psychicCheck: '点选座位通灵，查验身份',
  wolfWitchCheck: COPY.identity,
  gargoyleCheck: COPY.identity,
  pureWhiteCheck: COPY.identity,
});
