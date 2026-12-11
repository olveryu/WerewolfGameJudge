import { getDecryptoViewModel } from '@game-judge/game-engine/games/decrypto/public';

import {
  buildDecryptoStateForPhase,
  buildDecryptoTestLobby,
  prepareDecryptoTestGame,
  startDecryptoTestGame,
  toDecryptoTestView,
} from '@/test-utils/decryptoState';

import { requireDecryptoPlayingView } from '../decryptoPlayingView';

function playingView() {
  const state = prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby()));
  if (state.phase.kind !== 'playing') throw new Error('Expected a playing game');
  return { view: toDecryptoTestView(state), game: state.phase.game };
}

describe('requireDecryptoPlayingView', () => {
  it('narrows a playing view to its always-present parts', () => {
    const { view, game } = playingView();
    const narrowed = requireDecryptoPlayingView(view, game);
    expect(narrowed.game).toBe(game);
    expect(narrowed.keywords).toBe(game.keywords);
    expect(narrowed.encryptors).toBe(game.encryptors);
    expect(narrowed.submissions).toBe(view.submissions);
  });

  it('accepts the projected game a seat sees', () => {
    const { view } = playingView();
    const projected = getDecryptoViewModel(buildDecryptoStateForPhase('playing'), 0).game;
    expect(requireDecryptoPlayingView(view, projected).game).toBe(projected);
  });

  it.each(['lobby', 'teams', 'preparing'] as const)('fails fast in %s', (phase) => {
    const view = toDecryptoTestView(buildDecryptoStateForPhase(phase));
    expect(() => requireDecryptoPlayingView(view, playingView().game)).toThrow(
      `[FAIL-FAST] Decrypto playing view read in phase ${phase}`,
    );
  });

  it('fails fast without a game', () => {
    expect(() => requireDecryptoPlayingView(playingView().view, null)).toThrow('(game missing)');
  });

  it.each([
    ['submissions', { submissions: null }, {}],
    ['keywords', {}, { keywords: null }],
    ['encryptors', {}, { encryptors: null }],
  ] as const)(
    'fails fast when %s are missing, naming phase, round and step',
    (part, viewPatch, gamePatch) => {
      const { view, game } = playingView();
      expect(() =>
        requireDecryptoPlayingView({ ...view, ...viewPatch }, { ...game, ...gamePatch }),
      ).toThrow(
        new RegExp(
          String.raw`Decrypto playing view incomplete \(round 1, step encrypt, .*${part} missing`,
        ),
      );
    },
  );
});
