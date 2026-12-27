import { DECRYPTO_MARK_LIMIT } from '@game-judge/game-engine/games/decrypto/public';
import { getDecryptoViewModel } from '@game-judge/game-engine/games/decrypto/public';
import { render, screen, within } from '@testing-library/react';

import {
  buildDecryptoSecondRoundTestGame,
  buildDecryptoTestLobby,
  endDecryptoTestGame,
  prepareDecryptoTestGame,
  startDecryptoTestGame,
  submitDecryptoTestClues,
  toDecryptoTestView,
} from '@/test-utils/decryptoState';

import { DecryptoHudTeams, DecryptoMeter } from '../DecryptoHudTeams';
import { requireDecryptoPlayingView } from '../decryptoPlayingView';
import { DecryptoScoreTable } from '../DecryptoScoreTable';
import { DecryptoStatusStrip } from '../DecryptoTeamCard';

function spectatorView(state = buildDecryptoSecondRoundTestGame(buildDecryptoTestLobby())) {
  const viewModel = getDecryptoViewModel(state, null);
  return {
    view: requireDecryptoPlayingView(toDecryptoTestView(state), viewModel.game),
    roster: state.roster,
  };
}

describe('DecryptoStatusStrip', () => {
  it('pairs each team with its public writer seat and progress', () => {
    const { view, roster } = spectatorView();
    render(<DecryptoStatusStrip view={view} roster={roster} />);
    const strip = screen.getByRole('list', { name: '两队进度' });
    const items = within(strip).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(`蓝队${view.encryptors.blue + 1} 号出题人写线索中`);
    expect(items[1]).toHaveTextContent(`紫队${view.encryptors.purple + 1} 号出题人写线索中`);
  });

  it('follows the step: clues handed in, then decoding', () => {
    const clues = submitDecryptoTestClues(
      prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby())),
    );
    const { view, roster } = spectatorView(clues);
    render(<DecryptoStatusStrip view={view} roster={roster} />);
    expect(screen.getAllByText('解码中')).toHaveLength(2);
  });

  it('fails fast on a team seat without a seated player', () => {
    const { view, roster } = spectatorView();
    const missing = view.encryptors.purple;
    expect(() =>
      render(<DecryptoStatusStrip view={view} roster={{ ...roster, [missing]: null }} />),
    ).toThrow(`[FAIL-FAST] Decrypto seat ${missing} has no seated player`);
  });
});

describe('DecryptoMeter', () => {
  it('fills one printed stamp per point and leaves the remaining stamps empty', () => {
    const { container } = render(<DecryptoMeter marks kind="intercept" count={1} />);
    expect(container.firstElementChild?.children).toHaveLength(DECRYPTO_MARK_LIMIT);
    expect(container.querySelectorAll('[data-filled]')).toHaveLength(1);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('fails fast on a count outside the limit', () => {
    expect(() =>
      render(<DecryptoMeter kind="miscommunication" count={DECRYPTO_MARK_LIMIT + 1} />),
    ).toThrow(`[FAIL-FAST] Decrypto miscommunication count ${DECRYPTO_MARK_LIMIT + 1}`);
  });

  it('reads each HUD team as one group, marking our own', () => {
    const { view } = spectatorView();
    render(<DecryptoHudTeams game={view.game} myTeam="purple" />);
    expect(
      screen.getByRole('group', {
        name: `蓝队，拦截 0/${DECRYPTO_MARK_LIMIT}，误解 1/${DECRYPTO_MARK_LIMIT}`,
      }),
    ).not.toHaveAttribute('data-mine');
    expect(
      screen.getByRole('group', {
        name: `紫队（我方），拦截 0/${DECRYPTO_MARK_LIMIT}，误解 1/${DECRYPTO_MARK_LIMIT}`,
      }),
    ).toHaveAttribute('data-mine');
  });
});

describe('DecryptoScoreTable', () => {
  it('reads both teams’ marks, without a tiebreak when none was played', () => {
    const { view } = spectatorView();
    render(<DecryptoScoreTable game={view.game} />);
    const rows = within(screen.getByRole('list', { name: '比分' })).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining(`蓝队，拦截 0/${DECRYPTO_MARK_LIMIT}，误解 1/${DECRYPTO_MARK_LIMIT}`),
      expect.stringContaining(`紫队，拦截 0/${DECRYPTO_MARK_LIMIT}，误解 1/${DECRYPTO_MARK_LIMIT}`),
    ]);
    expect(screen.queryByText(/加赛/)).not.toBeInTheDocument();
  });

  it('adds each team’s tiebreak score once judged', () => {
    const ended = endDecryptoTestGame(
      prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby())),
    );
    if (ended.phase.kind !== 'ended') throw new Error('Expected an ended game');
    render(<DecryptoScoreTable game={ended.phase.game} />);
    const rows = within(screen.getByRole('list', { name: '比分' })).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('，加赛猜对 2/4');
    expect(rows[1]).toHaveTextContent('，加赛猜对 1/4');
  });
});
