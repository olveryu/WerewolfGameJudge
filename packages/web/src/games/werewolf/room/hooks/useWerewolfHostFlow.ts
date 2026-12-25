/**
 * useWerewolfHostFlow — the host's lifecycle commands behind their
 * confirm dialogs: deal, start, restart, bot shortcuts, MVP selection.
 *
 * Every command goes through the shared single-flight `submit`; the
 * dialogs only gate intent. A successful restart stops narration but
 * keeps the public board's clips ready for the next deal.
 * Narration preparation belongs to the audio orchestration, not host commands.
 */

import {
  GameStatus,
  werewolfMvpPacks,
  type WerewolfPublicCommand,
  type WerewolfView,
} from '@game-judge/game-engine/games/werewolf/public';
import { isBotOccupant } from '@game-judge/game-engine/platform/room/seating/roster';
import { useCallback, useState } from 'react';

import type { SubmitKey } from '@/components/keyPress';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import {
  HOST_FLOW_CONFIRM,
  restartConfirmation,
} from '@/features/room/model/hostManagementActions';
import type { RoomActionConfirmation } from '@/features/room/model/RoomAction';
import type { WerewolfAudioRuntime } from '@/games/werewolf/audio/WerewolfAudioPlayer';
import type { WerewolfSubmit } from '@/games/werewolf/model/WerewolfRoomSession';
import { isWerewolfReviewShared } from '@/games/werewolf/review/werewolfReview';
import { showDismissAlert } from '@/utils/alertPresets';

import type { WerewolfHostControlAction } from '../createWerewolfHostManagement';
import { WEREWOLF_ACTION_KEYS } from '../werewolfActionKeys';

interface MvpParticipant {
  readonly avatarUrl?: string | null;
  readonly userId: string;
  readonly seat: number;
  readonly displayName: string;
  readonly hasLeft: boolean;
}

export interface MvpSelection {
  readonly participants: readonly MvpParticipant[];
  readonly goldenPacks: number;
  /**
   * The confirm key for the picked participant (null: none picked, the key is disabled), a room
   * submit key under the MVP action key.
   */
  readonly selectKey: (userId: string | null) => SubmitKey;
}

interface WerewolfHostFlow {
  /** Submits `action` under the host key's `actionKey` (the host builder hands it over). */
  readonly onHostControl: (
    action: WerewolfHostControlAction,
    actionKey: string,
  ) => Promise<unknown>;
  /** What each host control asks before it runs; the surface showing the control presents it. */
  readonly hostControlConfirmations: Readonly<
    Record<WerewolfHostControlAction, RoomActionConfirmation>
  >;
  readonly markAllBotsViewed: (actionKey: string) => Promise<unknown>;
  readonly markAllBotsGroupConfirmed: (actionKey: string) => Promise<unknown>;
  /** The MVP picker while open at Ended with no MVP yet; null otherwise. */
  readonly mvpSelection: MvpSelection | null;
  readonly openMvpSelection: () => void;
  readonly closeMvpSelection: () => void;
}

interface UseWerewolfHostFlowInput {
  readonly state: WerewolfView;
  readonly submit: WerewolfSubmit;
  readonly audio: WerewolfAudioRuntime;
}

const ASSIGN_CONFIRM_TEXT = '所有座位已满，将洗牌并分配角色';
const START_CONFIRM_TITLE = '开始游戏？';
const START_CONFIRM_TEXT = '请将手机音量调到最大';

/** Manage the host's game commands and MVP selection. */
export function useWerewolfHostFlow(input: UseWerewolfHostFlowInput): WerewolfHostFlow {
  const { state, submit, audio } = input;
  const roleRevealRandomNonce = state.roleRevealRandomNonce ?? null;
  // The picker belongs to the deal it opened in: a new deal is a new game and closes it.
  const [mvpOpenNonce, setMvpOpenNonce] = useState<{ readonly nonce: string | null } | null>(null);
  const isMvpOpen = mvpOpenNonce !== null && mvpOpenNonce.nonce === roleRevealRandomNonce;

  const resetAudioThenSubmit = useCallback(
    async (label: string, command: WerewolfPublicCommand, actionKey: string) => {
      const succeeded = await submit(label, command, { actionKey });
      if (succeeded) {
        audio.stopNarration();
      }
    },
    [audio, submit],
  );

  const onHostControl = useCallback(
    (action: WerewolfHostControlAction, actionKey: string) => {
      switch (action) {
        case 'prepareToFlip':
          return submit(
            '分配角色',
            { type: 'werewolf.roles.assign', gameSequence: state.gameSequence },
            { actionKey },
          );
        case 'startGame':
          return submit(
            '开始游戏',
            { type: 'werewolf.game.begin', gameSequence: state.gameSequence },
            { actionKey },
          );
        case 'restart':
          return resetAudioThenSubmit(
            '重新开始',
            {
              type: 'werewolf.game.restart',
              gameSequence: state.gameSequence,
              wasEnded: state.status === GameStatus.Ended,
            },
            actionKey,
          );
      }
    },
    [resetAudioThenSubmit, state.gameSequence, state.status, submit],
  );
  const hostControlConfirmations: WerewolfHostFlow['hostControlConfirmations'] = {
    prepareToFlip: { title: HOST_FLOW_CONFIRM.assignTitle, body: ASSIGN_CONFIRM_TEXT },
    startGame: { title: START_CONFIRM_TITLE, body: START_CONFIRM_TEXT },
    restart: restartConfirmation(state.status === GameStatus.Ended, {
      keep: '座位和板子',
      warning:
        state.status !== GameStatus.Ended
          ? undefined
          : state.lastNightInfoConfirmed !== true
            ? '你尚未确认昨夜信息。'
            : !isWerewolfReviewShared(state)
              ? '你尚未授权玩家查看复盘。'
              : undefined,
    }),
  };

  const markAllBotsViewed = useCallback(
    (actionKey: string) =>
      submit('机器人查看身份', { type: 'werewolf.bots.markAllBotsViewed' }, { actionKey }),
    [submit],
  );

  const markAllBotsGroupConfirmed = useMarkAllBotsGroupConfirmed(state, submit);

  const canSelectMvp = state.status === GameStatus.Ended && state.mvpUserId === undefined;

  const openMvpSelection = useCallback(() => {
    if (!canSelectMvp) throw new Error('[FAIL-FAST] MVP selection opened outside Ended');
    if (state.startingParticipants === undefined) {
      showDismissAlert('无法评选 MVP', '本局缺少开局真人名单');
      return;
    }
    setMvpOpenNonce({ nonce: roleRevealRandomNonce });
  }, [canSelectMvp, roleRevealRandomNonce, state.startingParticipants]);

  const closeMvpSelection = useCallback(() => setMvpOpenNonce(null), []);

  const mvpSelection = ((): MvpSelection | null => {
    if (!isMvpOpen || !canSelectMvp) return null;
    const participants = state.startingParticipants;
    if (participants === undefined) {
      throw new Error('[FAIL-FAST] MVP selection is open without a starting roster');
    }
    return {
      participants: participants.map((participant) => {
        const occupant = state.roster[participant.seat];
        const isStillSeated =
          occupant != null && !isBotOccupant(occupant) && occupant.userId === participant.userId;
        return {
          ...participant,
          displayName: isStillSeated ? occupant.profile.displayName : '',
          avatarUrl: isStillSeated ? occupant.profile.avatarUrl : null,
          hasLeft: !isStillSeated,
        };
      }),
      goldenPacks: werewolfMvpPacks(state),
      selectKey: (mvpUserId) =>
        commandSubmitKey(WEREWOLF_ACTION_KEYS.selectMvp, '评选 MVP', async (actionKey) => {
          if (mvpUserId === null) {
            throw new Error('[FAIL-FAST] MVP confirm pressed with no participant picked');
          }
          // One-shot per deal (pinned by roleRevealRandomNonce): durable so a
          // dropped connection replays it instead of losing the pick.
          const ok = await submit(
            '评选 MVP',
            { type: 'werewolf.mvp.select', selection: { roleRevealRandomNonce, mvpUserId } },
            { durable: true, actionKey },
          );
          if (ok) setMvpOpenNonce(null);
        }),
    };
  })();

  return {
    onHostControl,
    hostControlConfirmations,
    markAllBotsViewed,
    markAllBotsGroupConfirmed,
    mvpSelection,
    openMvpSelection,
    closeMvpSelection,
  };
}

function useMarkAllBotsGroupConfirmed(
  state: WerewolfView,
  submit: WerewolfSubmit,
): (actionKey: string) => Promise<unknown> {
  const gameSequence = state.gameSequence;
  const currentStep = state.display.perspectives[0]?.step;
  return useCallback(
    (actionKey: string) => {
      if (currentStep === null || currentStep === undefined) {
        throw new Error('[FAIL-FAST] Bot acknowledgement without a current step');
      }
      return submit(
        '机器人确认',
        {
          type: 'werewolf.step.ackBots',
          gameSequence,
          stepId: currentStep.stepId,
          serial: currentStep.serial,
        },
        { actionKey },
      );
    },
    [currentStep, gameSequence, submit],
  );
}
