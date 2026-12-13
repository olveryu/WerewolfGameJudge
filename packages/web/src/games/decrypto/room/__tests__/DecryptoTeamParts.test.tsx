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
import { DecryptoTeamCard } from '../DecryptoTeamCard';

function spectatorView(state = buildDecryptoSecondRoundTestGame(buildDecryptoTestLobby())) {
  const viewModel = getDecryptoViewModel(state, null);
  return {
    view: requireDecryptoPlayingView(toDecryptoTestView(state), viewModel.game),
    seats: viewModel.seats,
  };
}

describe('DecryptoTeamCard', () => {
  it('lists the team’s seats in order with the encryptor marked, then the status line', () => {
    const { view, seats } = spectatorView();
    render(<DecryptoTeamCard view={view} team="blue" seats={seats} />);
    const card = screen.getByRole('article', { name: '蓝队' });
    const members = Object.entries(view.game.assignments)
      .filter(([, team]) => team === 'blue')
      .map(([seat]) => Number(seat))
      .toSorted((left, right) => left - right);
    const items = within(card).getAllByRole('listitem');
    expect(items).toHaveLength(members.length);
    for (const [index, seat] of members.entries()) {
      const name = seats.find((candidate) => candidate.seat === seat)?.displayName;
      expect(items[index]).toHaveAccessibleName(
        `${seat + 1} 号 ${name}${view.encryptors.blue === seat ? '，出题人' : ''}`,
      );
    }
    expect(card.querySelectorAll('[data-encryptor]')).toHaveLength(1);
    expect(card).toHaveTextContent('写线索中');
  });

  it('follows the step: clues handed in, then decoding', () => {
    const clues = submitDecryptoTestClues(
      prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby())),
    );
    const { view, seats } = spectatorView(clues);
    render(<DecryptoTeamCard view={view} team="purple" seats={seats} />);
    expect(screen.getByRole('article', { name: '紫队' })).toHaveTextContent('解码中');
  });

  it('fails fast on a team seat without a seated player', () => {
    const { view, seats } = spectatorView();
    const missing = Number(
      Object.entries(view.game.assignments).find(([, team]) => team === 'purple')?.[0],
    );
    expect(() =>
      render(
        <DecryptoTeamCard
          view={view}
          team="purple"
          seats={seats.filter((seat) => seat.seat !== missing)}
        />,
      ),
    ).toThrow(`[FAIL-FAST] Decrypto purple seat ${missing} has no seated player`);
  });
});

describe('DecryptoMeter', () => {
  it('draws one cell per mark up to the limit, the scored ones on', () => {
    const { container } = render(<DecryptoMeter kind="intercept" count={1} />);
    const cells = container.querySelectorAll('.decrypto-meter-cell');
    expect(cells).toHaveLength(DECRYPTO_MARK_LIMIT);
    expect([...cells].filter((cell) => cell.hasAttribute('data-on'))).toHaveLength(1);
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
    expect(rows[0]).toHaveTextContent('，加赛 2/4');
    expect(rows[1]).toHaveTextContent('，加赛 1/4');
  });
});
