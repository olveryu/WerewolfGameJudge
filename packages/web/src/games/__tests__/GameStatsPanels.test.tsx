import type { AvalonPublicStats } from '@game-judge/game-engine/games/avalon/public';
import type { DrawGuessPublicStats } from '@game-judge/game-engine/games/drawguess/public';
import type { FibPublicStats } from '@game-judge/game-engine/games/fibking/public';
import type { PictionaryPublicStats } from '@game-judge/game-engine/games/pictionary/public';
import { GAME_REGISTRY } from '@game-judge/game-engine/games/registry';
import type { StoryRelayPublicStats } from '@game-judge/game-engine/games/storyrelay/public';
import type { UndercoverPublicStats } from '@game-judge/game-engine/games/undercover/public';
import { GAME_TYPES } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';

import { HeadingsUnderTitle } from '@/components/SectionHeading';
import { AvalonStatsPanel } from '@/games/avalon/components/AvalonStatsPanel';
import { GAME_ACCOUNT_STATS_SECTIONS } from '@/games/catalog';
import { DrawGuessStatsPanel } from '@/games/drawguess/components/DrawGuessStatsPanel';
import { FibStatsPanel } from '@/games/fibking/components/FibStatsPanel';
import { type MatchSeat, presentMatchSeat } from '@/games/model/MatchResult';
import { PictionaryStatsPanel } from '@/games/pictionary/components/PictionaryStatsPanel';
import { StoryRelayStatsPanel } from '@/games/storyrelay/components/StoryRelayStatsPanel';
import { UndercoverStatsPanel } from '@/games/undercover/components/UndercoverStatsPanel';
import { sectionByHeading } from '@/test-utils/sectionByHeading';

interface StatsQueryMock<TStats> {
  data: TStats | undefined;
  isPending: boolean;
  isError: boolean;
}

const mocks = vi.hoisted(() => {
  const query = <TStats,>(): StatsQueryMock<TStats> => ({
    data: undefined,
    isPending: false,
    isError: false,
  });
  return {
    avalon: query<AvalonPublicStats>(),
    drawguess: query<DrawGuessPublicStats>(),
    fibking: query<FibPublicStats>(),
    pictionary: query<PictionaryPublicStats>(),
    storyrelay: query<StoryRelayPublicStats>(),
    undercover: query<UndercoverPublicStats>(),
  };
});

vi.mock('@/games/avalon/hooks/useAvalonPublicStats', () => ({
  useAvalonPublicStats: () => mocks.avalon,
}));
vi.mock('@/games/drawguess/hooks/useDrawGuessPublicStats', () => ({
  useDrawGuessPublicStats: () => mocks.drawguess,
}));
vi.mock('@/games/fibking/hooks/useFibPublicStats', () => ({
  useFibPublicStats: () => mocks.fibking,
}));
vi.mock('@/games/pictionary/hooks/usePictionaryPublicStats', () => ({
  usePictionaryPublicStats: () => mocks.pictionary,
}));
vi.mock('@/games/storyrelay/hooks/useStoryRelayPublicStats', () => ({
  useStoryRelayPublicStats: () => mocks.storyrelay,
}));
vi.mock('@/games/undercover/hooks/useUndercoverPublicStats', () => ({
  useUndercoverPublicStats: () => mocks.undercover,
}));

function resetMocks() {
  for (const result of Object.values(mocks)) {
    result.data = undefined;
    result.isPending = false;
    result.isError = false;
  }
}

beforeEach(resetMocks);

it("presents each game's recorded facts as the card shows them, without inferring missing results", () => {
  function seat(gameType: string, facts: Partial<MatchSeat>) {
    const section = GAME_ACCOUNT_STATS_SECTIONS.find(
      (candidate) => candidate.gameType === gameType,
    );
    if (!section) throw new Error(`Missing ${gameType} stats`);
    const shown = presentMatchSeat(section.result, {
      seat: 0,
      role: null,
      team: null,
      score: null,
      outcome: null,
      details: null,
      ...facts,
    });
    return {
      headline: shown.headline,
      team: shown.team?.label ?? null,
      outcome: shown.outcome,
      facts: shown.facts,
      portrait: shown.portrait !== null,
    };
  }
  expect(seat('avalon', { role: 'merlin', team: 'good', outcome: 'win' })).toEqual({
    headline: '梅林',
    team: '好人',
    outcome: 'win',
    facts: [],
    portrait: true,
  });
  expect(seat('werewolf', { role: 'witch', team: 'god', outcome: 'win' })).toEqual({
    headline: '女巫',
    team: '神',
    outcome: null,
    facts: [],
    portrait: true,
  });
  expect(seat('decrypto', { team: 'purple', outcome: 'draw' })).toMatchObject({
    headline: '平局',
    team: '紫队',
    outcome: 'draw',
    portrait: false,
  });
  expect(seat('drawguess', { score: 0, details: { rank: 2 } })).toMatchObject({
    headline: '0 分',
    facts: ['第 2 名'],
  });
  expect(
    seat('spotmatch', { outcome: 'loss', details: { correctCards: 0, mistakes: 1 } }),
  ).toMatchObject({
    headline: '失败',
    facts: ['正确 0 张', '误点 1 次'],
  });
  expect(
    seat('fibking', { details: { guesserRounds: 1, honestRounds: 2, fibberRounds: 0 } }),
  ).toMatchObject({ headline: '瞎掰王 0 轮', facts: ['大聪明 1 轮', '老实人 2 轮'] });
  expect(
    seat('pictionary', { details: { textSubmissions: 3, drawingSubmissions: 2 } }),
  ).toMatchObject({
    headline: '作画 2 次',
    facts: ['写词 3 次'],
  });
  expect(seat('storyrelay', { details: { paragraphsSubmitted: 4 } })).toMatchObject({
    headline: '提交 4 段',
    facts: [],
  });
  expect(seat('drawbluff', { details: { correctGuesses: 1, fooledPlayers: 3 } })).toMatchObject({
    headline: '猜中 1 次',
    facts: ['骗过 3 人'],
  });
  expect(() => seat('storyrelay', {})).toThrow('[FAIL-FAST]');
  expect(() => seat('avalon', { role: 'merlin', team: 'nobody' })).toThrow('[FAIL-FAST]');
});

/** Placed as the settings page places a panel: under its stats card's own h2 title. */
function renderInStatsCard(panel: ReactElement) {
  return render(<HeadingsUnderTitle>{panel}</HeadingsUnderTitle>);
}

describe('game-owned account statistics panels', () => {
  it('registers account panels once, in game order, only for games that complete player games', () => {
    // Statistics ride the completion settlement: a `none` reward policy never completes a player
    // game, so it cannot own a panel. A completing game may still declare no statistics.
    const panelGameTypes = GAME_ACCOUNT_STATS_SECTIONS.map((section) => section.gameType);
    expect(panelGameTypes).toEqual(
      GAME_TYPES.filter((gameType) => panelGameTypes.includes(gameType)),
    );
    expect(new Set(panelGameTypes).size).toBe(panelGameTypes.length);
    for (const gameType of panelGameTypes) {
      expect(GAME_REGISTRY[gameType].rewards.policy).not.toBe('none');
    }
  });

  it('shows Avalon faction outcomes and expandable per-role wins', () => {
    mocks.avalon.data = {
      gameType: 'avalon',
      gamesPlayed: 1,
      roles: [
        { role: 'merlin', gamesPlayed: 1, wins: 1 },
        { role: 'assassin', gamesPlayed: 1, wins: 0 },
      ],
    };

    renderInStatsCard(<AvalonStatsPanel userId="user-1" />);
    const factions = sectionByHeading(screen, { level: 3, name: '阵营胜率' });
    expect(within(factions).getByText('好人')).toBeInTheDocument();
    expect(within(factions).getByText('1胜/1局')).toBeInTheDocument();
    fireEvent.click(screen.getByText(/各身份胜率/));
    expect(screen.getByText('梅林')).toBeInTheDocument();
    expect(screen.getByText('刺客')).toBeInTheDocument();
  });

  it('shows Undercover role-specific win ratios', () => {
    mocks.undercover.data = {
      gameType: 'undercover',
      gamesPlayed: 2,
      roles: [
        { role: 'civilian', gamesPlayed: 1, wins: 1 },
        { role: 'undercover', gamesPlayed: 1, wins: 0 },
      ],
    };

    renderInStatsCard(<UndercoverStatsPanel userId="user-1" />);
    const roleStats = sectionByHeading(screen, { level: 3, name: '各身份胜率' });
    expect(roleStats).toHaveTextContent(/平民.*1胜\/1局/);
    expect(roleStats).toHaveTextContent(/卧底.*0胜\/1局/);
    expect(roleStats).toHaveTextContent(/白板.*0胜\/0局/);
  });

  it('shows FibKing role distribution as raw rounds and counts', () => {
    mocks.fibking.data = {
      gameType: 'fibking',
      gamesPlayed: 4,
      guesserRounds: 2,
      honestRounds: 1,
      fibberRounds: 1,
      honestFoundRounds: 1,
      honestRevealedRounds: 0,
      fibberRevealedCount: 1,
    };

    render(<FibStatsPanel userId="user-1" />);
    expect(screen.getByText('大聪明 · 找到老实人')).toBeInTheDocument();
    expect(screen.getByText('瞎掰王 · 被误选')).toBeInTheDocument();
    expect(screen.getByText('2轮')).toBeInTheDocument();
    expect(screen.getByText('1次')).toBeInTheDocument();
  });

  it('shows DrawGuess attempts, timing, and received reactions', () => {
    mocks.drawguess.data = {
      gameType: 'drawguess',
      gamesPlayed: 1,
      guessAttempts: 5,
      guessRounds: 2,
      guessedRounds: 1,
      guessTimeMs: 12000,
      guessTimedRounds: 1,
      drawingRounds: 1,
      guessedDrawingRounds: 1,
      totalScore: 80,
      flowersReceived: 2,
      eggsReceived: 1,
      tomatoesReceived: 0,
    };

    renderInStatsCard(<DrawGuessStatsPanel userId="user-1" />);
    expect(screen.getByText('猜词次数')).toBeInTheDocument();
    expect(screen.getByText('5次')).toBeInTheDocument();
    expect(screen.getByText('12.0秒')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: '累计收到' })).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('shows Pictionary creation totals without a win-rate metric', () => {
    mocks.pictionary.data = {
      gameType: 'pictionary',
      gamesPlayed: 3,
      textSubmissions: 6,
      drawingSubmissions: 5,
    };

    render(<PictionaryStatsPanel userId="user-1" />);
    expect(screen.getByText('写词')).toBeInTheDocument();
    expect(screen.getByText('6次')).toBeInTheDocument();
    expect(screen.queryByText(/胜率/)).toBeNull();
  });

  it('shows Story Relay paragraph submissions', () => {
    mocks.storyrelay.data = {
      gameType: 'storyrelay',
      gamesPlayed: 2,
      paragraphsSubmitted: 7,
    };

    render(<StoryRelayStatsPanel userId="user-1" />);
    expect(screen.getByText('写下的段落')).toBeInTheDocument();
    expect(screen.getByText('7段')).toBeInTheDocument();
  });
});
