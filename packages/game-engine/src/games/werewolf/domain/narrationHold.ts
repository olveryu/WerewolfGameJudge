import { guardNarrationHold, type NarrationHoldPolicy } from '../../../platform/audio';
import type { WerewolfCommand } from '../commands/types';
import type { GameState } from './protocol/types';

/**
 * Narration hold: while narration plays (each night step, and the night-end batch that carries
 * into the sheriff election or the ended game), every table action waits. Exempt: the host's ack
 * that ends the batch, a seated player's account data, the settle clock (no narrated window
 * carries an expirable deadline, so its own guards refuse it), and the system's level refresh,
 * which only updates seat badges.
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

/**
 * The reason a Werewolf command is refused while narration plays, or `null` when it may proceed.
 * The engine applies it at its decide entry; projections that promise a command will be accepted
 * ask it too.
 */
export function guardWerewolfNarrationHold(
  state: Pick<GameState, 'isAudioPlaying'>,
  commandType: WerewolfCommand['type'],
): 'forbidden_while_audio_playing' | null {
  return guardNarrationHold(
    state,
    commandType,
    WEREWOLF_NARRATION_HOLD,
    'forbidden_while_audio_playing',
  );
}
