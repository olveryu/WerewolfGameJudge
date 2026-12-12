/**
 * The one narrowing of a Decrypto room view to its playing/ended parts.
 *
 * The projection types its submissions, keywords and encryptors as nullable because the lobby,
 * team and preparing phases have none; once a game is playing or ended the engine always sends
 * them. Screens read this narrowed view instead of guarding each read, so a phase mismatch fails
 * here, once, with the context to find it.
 */

import type {
  DecryptoGame,
  DecryptoSubmissions,
  DecryptoView,
} from '@game-judge/game-engine/games/decrypto/public';

export interface DecryptoPlayingView {
  /** The game as its reader sees it (see `requireDecryptoPlayingView`). */
  readonly game: DecryptoGame;
  readonly submissions: DecryptoSubmissions;
  readonly keywords: NonNullable<DecryptoGame['keywords']>;
  readonly encryptors: NonNullable<DecryptoGame['encryptors']>;
}

/**
 * The playing/ended view with its always-present parts typed as such.
 * @param game The game as its reader sees it: the stage passes `viewModel.game` (projected for the
 *   seat it acts for); the seat adapter passes the phase's own game (the viewer's authoritative view).
 */
export function requireDecryptoPlayingView(
  state: DecryptoView,
  game: DecryptoGame | null,
): DecryptoPlayingView {
  const { phase } = state;
  if ((phase.kind !== 'playing' && phase.kind !== 'ended') || game === null)
    throw new Error(
      `[FAIL-FAST] Decrypto playing view read in phase ${phase.kind} ` +
        `(game ${game === null ? 'missing' : 'present'})`,
    );
  if (state.submissions === null || game.keywords === null || game.encryptors === null)
    throw new Error(
      `[FAIL-FAST] Decrypto ${phase.kind} view incomplete (round ${game.round}, step ${game.step}, ` +
        `submissions ${state.submissions === null ? 'missing' : 'present'}, ` +
        `keywords ${game.keywords === null ? 'missing' : 'present'}, ` +
        `encryptors ${game.encryptors === null ? 'missing' : 'present'})`,
    );
  return {
    game,
    submissions: state.submissions,
    keywords: game.keywords,
    encryptors: game.encryptors,
  };
}
