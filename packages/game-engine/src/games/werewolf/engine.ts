/** Concrete authoritative Werewolf engine definition. */

import { guardNarrationHold, type NarrationHoldPolicy } from '../../platform/audio';
import {
  type CommandContext,
  commit,
  type CommonGameLifecycle,
  type CreateGameContext,
  type Decision,
  type GameEngineDefinition,
  reject,
} from '../../platform/engine';
import { WEREWOLF_GAME_TYPE, type WerewolfGameType } from '../../platform/protocol/gameTypes';
import { REASON_CONTROLLED_SEAT_NOT_ALLOWED } from '../../platform/protocol/reasons';
import { decideConfirmViewed, decideMarkBotsViewed } from '../../platform/room/identityViewing';
import { getMvpGoldenPacks } from '../../product/rewards/earnings';
import type { WerewolfCommand } from './commands/types';
import {
  resolveEffectiveSeatActor,
  resolveHostActor,
  resolveSystemActor,
  resolveUserActor,
} from './domain/actor';
import { commitActions, handlerResultToDecision } from './domain/decision';
import { handleApplyRosterLevels, handleAudioAck } from './domain/handlers/commandHandlers';
import {
  handleAbortGame,
  handleAssignRoles,
  handleBoardNominate,
  handleBoardUpvote,
  handleBoardWithdraw,
  handleReturnToLobbyGame,
  handleShareNightReview,
} from './domain/handlers/gameControlHandler';
import {
  handleAdvanceSheriffElection,
  handleCancelSheriffRegistration,
  handleCastSheriffVote,
  handleEndSheriffElectionBySelfDestruct,
  handleRegisterSheriffCandidate,
  handleWithdrawSheriffCandidate,
} from './domain/handlers/sheriffElectionHandler';
import {
  handleBeginSpecNight,
  handleSpecNightBotAcknowledgements,
  handleSpecNightSubmission,
} from './domain/handlers/specNightHandler';
import type { HandlerResult } from './domain/handlers/types';
import {
  createTemplateFromRoles,
  type GameRuleOverrides,
  GameStatus,
  type RoleId,
  validateTemplateRoles,
} from './domain/models';
import { decidePhaseExpiry } from './domain/phaseExpiry';
import { getWerewolfViewingParticipants } from './domain/playerHelpers';
import type { GameState } from './domain/protocol/types';
import { gameReducer } from './domain/reducer/gameReducer';
import type { StateAction } from './domain/reducer/types';
import { decideWerewolfRoom, isWerewolfRoomCommand } from './domain/seating';
import { buildInitialGameState } from './domain/state/buildInitialState';
import { normalizeState } from './domain/state/normalize';
import { createWerewolfGameEndedEffect } from './effects/gameEnded';
import type { WerewolfEffect } from './effects/types';

export interface WerewolfConfig {
  readonly templateRoles: readonly RoleId[];
  readonly rules?: Readonly<GameRuleOverrides>;
}

type WerewolfDecision = Decision<StateAction, WerewolfEffect>;

function commandAllowsControlledSeat(command: WerewolfCommand): boolean {
  switch (command.type) {
    case 'werewolf.step.submit':
    case 'werewolf.role.viewed':
    case 'werewolf.sheriff.register':
    case 'werewolf.sheriff.cancelRegistration':
    case 'werewolf.sheriff.withdraw':
    case 'werewolf.sheriff.vote':
      return true;
    case 'room.seat.take':
    case 'room.seat.leave':
    case 'room.seat.kick':
    case 'room.seat.clear':
    case 'room.seat.fillBots':
    case 'room.profile.update':
    case 'werewolf.roles.assign':
    case 'werewolf.game.restart':
    case 'werewolf.mvp.select':
    case 'werewolf.bots.markAllBotsViewed':
    case 'werewolf.config.update':
    case 'werewolf.review.share':
    case 'werewolf.lastNightInfo.confirm':
    case 'werewolf.board.nominate':
    case 'werewolf.board.upvote':
    case 'werewolf.board.withdraw':
    case 'werewolf.game.begin':
    case 'werewolf.sheriff.advance':
    case 'werewolf.sheriff.endBySelfDestruct':
    case 'werewolf.audio.ack':
    case 'werewolf.phase.retrySettle':
    case 'werewolf.phase.settleExpired':
    case 'werewolf.step.ackBots':
    case 'werewolf.growth.applyRosterLevels':
      return false;
  }
  const exhaustive: never = command;
  return exhaustive;
}

function decideHandler(
  state: GameState,
  result: HandlerResult,
  context: CommandContext,
  progressAfterSuccess = false,
): WerewolfDecision {
  return handlerResultToDecision(state, result, context, { progressAfterSuccess });
}

function createInitialState(config: WerewolfConfig, context: CreateGameContext): GameState {
  const templateRoles = [...config.templateRoles];
  const validationReason = validateTemplateRoles(templateRoles);
  if (validationReason !== null) {
    throw new Error(`Invalid Werewolf config: ${validationReason}`);
  }

  const baseTemplate = createTemplateFromRoles(templateRoles);
  const template = {
    ...baseTemplate,
    rules: {
      ...config.rules,
      isSheriffElectionEnabled: config.rules?.isSheriffElectionEnabled ?? true,
    },
  };
  return normalizeState(buildInitialGameState(context.roomCode, context.hostUserId, template));
}

export function getWerewolfLifecycle(state: GameState): CommonGameLifecycle {
  switch (state.status) {
    case GameStatus.Unseated:
    case GameStatus.Seated:
    case GameStatus.Assigned:
    case GameStatus.Ready:
      return 'setup';
    case GameStatus.Ongoing:
    case GameStatus.Day:
      return 'ongoing';
    case GameStatus.Ended:
      return 'ended';
  }
  const exhaustive: never = state.status;
  return exhaustive;
}

/**
 * Narration hold: while narration plays (each night step, the night-end
 * batch that carries into the sheriff election or the ended game, and
 * the election's own announcements), every table action waits. Exempt:
 * the host's ack that ends the batch, a seated player's account data,
 * the settle clock (the sheriff result settles while its announcement
 * plays), and the system's level refresh, which only updates badges.
 */
const WEREWOLF_NARRATION_HOLD: NarrationHoldPolicy<WerewolfCommand['type']> = {
  'room.seat.take': 'held',
  'room.seat.leave': 'held',
  'room.seat.kick': 'held',
  'room.seat.clear': 'held',
  'room.seat.fillBots': 'held',
  'room.profile.update': 'exempt',
  'werewolf.roles.assign': 'held',
  'werewolf.game.restart': 'held',
  'werewolf.mvp.select': 'held',
  'werewolf.bots.markAllBotsViewed': 'held',
  'werewolf.step.submit': 'held',
  'werewolf.step.ackBots': 'held',
  'werewolf.role.viewed': 'held',
  'werewolf.config.update': 'held',
  'werewolf.review.share': 'held',
  'werewolf.lastNightInfo.confirm': 'held',
  'werewolf.board.nominate': 'held',
  'werewolf.board.upvote': 'held',
  'werewolf.board.withdraw': 'held',
  'werewolf.game.begin': 'held',
  'werewolf.sheriff.register': 'held',
  'werewolf.sheriff.cancelRegistration': 'held',
  'werewolf.sheriff.withdraw': 'held',
  'werewolf.sheriff.vote': 'held',
  'werewolf.sheriff.advance': 'held',
  'werewolf.sheriff.endBySelfDestruct': 'held',
  'werewolf.audio.ack': 'exempt',
  'werewolf.phase.retrySettle': 'exempt',
  'werewolf.growth.applyRosterLevels': 'exempt',
  'werewolf.phase.settleExpired': 'exempt',
};

function decideWerewolfCommandRules(
  state: GameState,
  command: WerewolfCommand,
  context: CommandContext,
): WerewolfDecision {
  const heldReason = guardNarrationHold(
    state,
    command.type,
    WEREWOLF_NARRATION_HOLD,
    'forbidden_while_audio_playing',
  );
  if (heldReason !== null) return reject(heldReason);
  if (context.controlledSeat !== null && !commandAllowsControlledSeat(command)) {
    return reject(REASON_CONTROLLED_SEAT_NOT_ALLOWED);
  }

  // Room Commands (E-1): seat / profile / fill / config commands are
  // decided by the shared platform skeleton; werewolf injects its
  // phase vocabulary, its SEATS_CHANGED event form, and its config
  // facts in domain/seating.
  if (isWerewolfRoomCommand(command)) {
    return decideWerewolfRoom(state, command, context);
  }

  switch (command.type) {
    case 'werewolf.roles.assign': {
      const actor = resolveHostActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleAssignRoles({ type: 'ASSIGN_ROLES' }, actor.value.handlerContext, context),
        context,
      );
    }
    case 'werewolf.game.restart': {
      const actor = resolveHostActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      if (
        state.status === GameStatus.Unseated ||
        state.status === GameStatus.Seated ||
        state.gameSequence !== command.gameSequence ||
        (state.status === GameStatus.Ended) !== command.wasEnded
      )
        return reject('invalid_status');
      return decideHandler(
        state,
        command.wasEnded
          ? handleReturnToLobbyGame(
              { type: 'RETURN_TO_LOBBY' },
              actor.value.handlerContext,
              context,
            )
          : handleAbortGame({ type: 'ABORT_GAME' }, actor.value.handlerContext, context),
        context,
      );
    }
    case 'werewolf.mvp.select': {
      const actor = resolveHostActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      const { selection } = command;
      if (state.mvpUserId !== undefined) return reject('mvp_already_selected');
      if (
        state.status !== GameStatus.Ended ||
        state.startingParticipants === undefined ||
        selection.roleRevealRandomNonce !== (state.roleRevealRandomNonce ?? null) ||
        !state.startingParticipants.some((player) => player.userId === selection.mvpUserId)
      )
        return reject('mvp_selection_invalid');
      return commit<StateAction, WerewolfEffect>({
        events: [{ type: 'SELECT_MVP', mvpUserId: selection.mvpUserId }],
        broadcast: 'state',
        effects:
          getMvpGoldenPacks(state.startingParticipants.length) === 0
            ? []
            : [
                {
                  type: 'werewolf.mvp.awarded',
                  payload: {
                    roundId: JSON.stringify(selection.roleRevealRandomNonce),
                    completedAt: context.nowMs,
                    participantUserIds: [selection.mvpUserId],
                    humanPlayerCount: state.startingParticipants.length,
                  },
                },
              ],
      });
    }
    case 'werewolf.bots.markAllBotsViewed': {
      const actor = resolveHostActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      // Identity Viewing Protocol scaffold (F-3): the shared skeleton
      // owns the gate order and the per-seat viewed actions; werewolf
      // injects its Assigned window as the gate and its own action
      // vocabulary as the viewed record.
      return decideMarkBotsViewed({
        gateRejection: state.status !== GameStatus.Assigned ? reject('invalid_status') : null,
        participants: getWerewolfViewingParticipants(state),
        viewedSeats: state.roleViewedSeats,
        noBotSeatsReason: 'no_bot_seats',
        buildViewedEvent: (seat) => ({ type: 'PLAYER_VIEWED_ROLE', payload: { seat } }),
        commit: commitActions,
      });
    }
    case 'werewolf.step.submit': {
      const actor = resolveEffectiveSeatActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleSpecNightSubmission(
          state,
          actor.value.seat,
          command.gameSequence,
          command.submission,
          context.randomSeed,
        ),
        context,
        true,
      );
    }
    case 'werewolf.step.ackBots': {
      const actor = resolveHostActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleSpecNightBotAcknowledgements(state, command),
        context,
        true,
      );
    }
    case 'werewolf.role.viewed': {
      const actor = resolveEffectiveSeatActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      // Identity Viewing Protocol confirm: the shared skeleton owns
      // the gate order; werewolf injects its Assigned window as the
      // phase policy (a seat whose record exists still confirms after
      // the checkpoint flipped the room to Ready) and its own action
      // vocabulary as the viewed record. A confirmation from an earlier
      // deal (a durable replay after a restart) never records the new one.
      return decideConfirmViewed({
        actingSeat: { kind: 'resolved', value: actor.value.seat },
        viewedSeats: state.roleViewedSeats,
        phaseRejection:
          state.status !== GameStatus.Assigned || state.gameSequence !== command.gameSequence
            ? reject('invalid_status')
            : null,
        buildViewedEvent: (seat) => ({ type: 'PLAYER_VIEWED_ROLE', payload: { seat } }),
        commit: commitActions,
      });
    }
    case 'werewolf.lastNightInfo.confirm': {
      const actor = resolveHostActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      if (state.gameSequence !== command.gameSequence) return reject('invalid_status');
      if (state.status !== GameStatus.Day && state.status !== GameStatus.Ended) {
        return reject('invalid_status');
      }
      if (state.lastNightInfoConfirmed === true) return commitActions([]);
      return commitActions([{ type: 'CONFIRM_LAST_NIGHT_INFO' }]);
    }
    case 'werewolf.review.share': {
      const actor = resolveHostActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleShareNightReview(
          { type: 'SHARE_NIGHT_REVIEW', allowedSeats: [...command.allowedSeats] },
          actor.value.handlerContext,
        ),
        context,
      );
    }
    case 'werewolf.board.nominate': {
      const actor = resolveUserActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleBoardNominate(
          {
            type: 'BOARD_NOMINATE',
            payload: {
              userId: actor.value.userId,
              displayName: command.displayName,
              roles: [...command.roles],
            },
          },
          actor.value.handlerContext,
        ),
        context,
      );
    }
    case 'werewolf.board.upvote': {
      const actor = resolveUserActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleBoardUpvote(
          {
            type: 'BOARD_UPVOTE',
            payload: { targetUserId: command.targetUserId, voterUid: actor.value.userId },
          },
          actor.value.handlerContext,
        ),
        context,
      );
    }
    case 'werewolf.board.withdraw': {
      const actor = resolveUserActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleBoardWithdraw(
          { type: 'BOARD_WITHDRAW', payload: { userId: actor.value.userId } },
          actor.value.handlerContext,
        ),
        context,
      );
    }
    case 'werewolf.game.begin': {
      const actor = resolveHostActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleBeginSpecNight(actor.value.handlerContext.state),
        context,
        true,
      );
    }
    case 'werewolf.sheriff.register': {
      const actor = resolveEffectiveSeatActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleRegisterSheriffCandidate(
          { type: 'REGISTER_SHERIFF_CANDIDATE', payload: { seat: actor.value.seat } },
          actor.value.handlerContext,
        ),
        context,
      );
    }
    case 'werewolf.sheriff.cancelRegistration': {
      const actor = resolveEffectiveSeatActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleCancelSheriffRegistration(
          { type: 'CANCEL_SHERIFF_REGISTRATION', payload: { seat: actor.value.seat } },
          actor.value.handlerContext,
        ),
        context,
      );
    }
    case 'werewolf.sheriff.withdraw': {
      const actor = resolveEffectiveSeatActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleWithdrawSheriffCandidate(
          { type: 'WITHDRAW_SHERIFF_CANDIDATE', payload: { seat: actor.value.seat } },
          actor.value.handlerContext,
        ),
        context,
      );
    }
    case 'werewolf.sheriff.vote': {
      const actor = resolveEffectiveSeatActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleCastSheriffVote(
          {
            type: 'CAST_SHERIFF_VOTE',
            payload: { voterSeat: actor.value.seat, targetSeat: command.targetSeat },
          },
          actor.value.handlerContext,
          context,
        ),
        context,
      );
    }
    case 'werewolf.sheriff.advance': {
      const actor = resolveHostActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleAdvanceSheriffElection(
          { type: 'ADVANCE_SHERIFF_ELECTION' },
          actor.value.handlerContext,
          context,
        ),
        context,
      );
    }
    case 'werewolf.sheriff.endBySelfDestruct': {
      const actor = resolveHostActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleEndSheriffElectionBySelfDestruct(
          { type: 'END_SHERIFF_ELECTION_BY_SELF_DESTRUCT' },
          actor.value.handlerContext,
          context,
        ),
        context,
      );
    }
    case 'werewolf.audio.ack': {
      const actor = resolveHostActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(
        state,
        handleAudioAck(command.audioBatchId, actor.value.handlerContext),
        context,
        true,
      );
    }
    case 'werewolf.phase.settleExpired':
      return decidePhaseExpiry(state, context);
    case 'werewolf.phase.retrySettle': {
      // Host self-rescue (D3 follow-up): re-drives the current phase's
      // settle through the same guard sequence and dispatch as the
      // scheduled delivery, on the uncontrolled-user channel. A host
      // acting through a takeover seat is rejected by resolveHostActor.
      const actor = resolveHostActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decidePhaseExpiry(state, context, 'uncontrolledUser');
    }
    case 'werewolf.growth.applyRosterLevels': {
      const actor = resolveSystemActor(state, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      return decideHandler(state, handleApplyRosterLevels(command.levels), context);
    }
  }

  const exhaustive: never = command;
  return exhaustive;
}

function finalizeWerewolfDecision(state: GameState, decision: WerewolfDecision): WerewolfDecision {
  if (decision.kind === 'reject' || state.status === GameStatus.Ended) return decision;

  let nextState = state;
  for (const event of decision.events) {
    nextState = gameReducer(nextState, event);
  }
  if (nextState.status !== GameStatus.Ended) return decision;

  return {
    ...decision,
    effects: [...decision.effects, createWerewolfGameEndedEffect(nextState)],
  };
}

export function decideWerewolfCommand(
  state: GameState,
  command: WerewolfCommand,
  context: CommandContext,
): WerewolfDecision {
  return finalizeWerewolfDecision(state, decideWerewolfCommandRules(state, command, context));
}

export const werewolfEngine = {
  gameType: WEREWOLF_GAME_TYPE,
  capabilities: {
    nightPhase: true,
    botsAndTakeover: true,
    identityViewing: true,
    revealAnimation: true,
    stageDeadline: true,
    audioOrchestration: true,
    wordLibrary: false,
    gallery: false,
    hostConfig: true,
    botBulkViewing: true,
  },
  createInitialState,
  decide: decideWerewolfCommand,
  evolve: gameReducer,
  normalize: normalizeState,
  getLifecycle: getWerewolfLifecycle,
} satisfies GameEngineDefinition<
  WerewolfGameType,
  GameState,
  WerewolfConfig,
  WerewolfCommand,
  StateAction,
  WerewolfEffect
>;

export type WerewolfEngine = typeof werewolfEngine;
