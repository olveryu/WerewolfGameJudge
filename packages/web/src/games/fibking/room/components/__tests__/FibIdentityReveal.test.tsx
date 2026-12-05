/**
 * FibKing identity surfaces: the seated player's own reveal (per-role word/definition visibility,
 * the round's word in the left column, no skipping) and the public view (spectator / ended round)
 * in the role introduction sheet, on the same test handles.
 */
import type { FibRoundView } from '@game-judge/game-engine/games/fibking/public';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RoleIntroSheet } from '@/features/room/components/RoleIntroSheet';
import type { RoleViewing } from '@/features/room/controllers/useRoleViewing';
import { TESTIDS } from '@/testids';

import { FibIdentityReveal } from '../FibIdentityReveal';
import { toFibPublicViewData } from '../FibRoleCardAdapter';

function viewing(overrides: Partial<RoleViewing> = {}): RoleViewing {
  return {
    isOpen: true,
    isPending: false,
    entrance: 'review',
    isConfirmationDisabled: false,
    open: vi.fn(),
    close: vi.fn(),
    ...overrides,
  };
}

function renderReveal(view: FibRoundView, roleViewing: RoleViewing = viewing()) {
  return render(<FibIdentityReveal viewing={roleViewing} view={view} seat={2} />);
}

const ENDED_VIEW: Extract<FibRoundView, { phase: 'ended' }> = {
  phase: 'ended',
  roundId: 'round-1',
  viewerSeat: null,
  viewerRole: null,
  word: '山谷',
  definition: {
    coreMeaning: '两山之间低洼而且狭长的自然地形区域。',
    usageNote: '常用于描述山地之间可供河流或道路穿行的低地。',
  },
  guesserSeat: 0,
  honestSeat: 1,
};

function createOngoingView(
  viewerRole: Exclude<Extract<FibRoundView, { phase: 'ongoing' }>['viewerRole'], null>,
  word = '山谷',
): Extract<FibRoundView, { phase: 'ongoing' }> {
  return {
    phase: 'ongoing',
    roundId: 'round-1',
    viewerSeat: viewerRole === 'guesser' ? 0 : viewerRole === 'honest' ? 1 : 2,
    viewerRole,
    word,
    definition:
      viewerRole === 'honest'
        ? {
            coreMeaning: '两山之间低洼而且狭长的自然地形区域。',
            usageNote: '常用于描述山地之间可供河流或道路穿行的低地。',
          }
        : null,
    guesserSeat: 0,
    honestSeat: null,
    guesses: [],
  };
}

function createViewingView(viewerHasViewed: boolean): Extract<FibRoundView, { phase: 'viewing' }> {
  return {
    phase: 'viewing',
    roundId: 'round-1',
    viewerSeat: 2,
    viewerRole: 'fibber',
    word: '山谷',
    definition: null,
    guesserSeat: 0,
    honestSeat: null,
    viewerHasViewed,
    unviewedSeats: viewerHasViewed ? [0, 1] : [0, 1, 2],
  };
}

describe('FibIdentityReveal', () => {
  it.each([
    ['guesser', '大聪明'],
    ['fibber', '瞎掰王'],
  ] as const)('shows the word but hides the definition for %s', (role, roleName) => {
    renderReveal(createOngoingView(role));

    expect(screen.getByTestId(TESTIDS.fibIdentityModal)).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.fibIdentityRole)).toHaveTextContent(roleName);
    expect(screen.getByTestId(TESTIDS.fibIdentityWord)).toHaveTextContent('山谷');
    expect(screen.getByTestId(TESTIDS.fibIdentityPinyin)).toHaveTextContent('shān gǔ');
    expect(screen.queryByTestId(TESTIDS.fibIdentityDefinition)).toBeNull();
    expect(screen.queryByTestId(TESTIDS.fibIdentityCoreMeaning)).toBeNull();
    expect(screen.queryByTestId(TESTIDS.fibIdentityUsageNote)).toBeNull();
  });

  it('shows the word and definition to the honest player', () => {
    renderReveal(createOngoingView('honest'));

    expect(screen.getByTestId(TESTIDS.fibIdentityRole)).toHaveTextContent('老实人');
    expect(screen.getByTestId(TESTIDS.fibIdentityCoreMeaning)).toHaveTextContent(
      '两山之间低洼而且狭长的自然地形区域。',
    );
    expect(screen.getByTestId(TESTIDS.fibIdentityUsageNote)).toHaveTextContent(
      '常用于描述山地之间可供河流或道路穿行的低地。',
    );
  });

  it("puts the round's word in the left column only, instead of a faction", () => {
    renderReveal(createOngoingView('fibber', '电子榨菜'));

    const info = document.querySelector('.identity-reveal-info');
    if (!(info instanceof HTMLElement)) throw new Error('Missing the reveal info column');
    expect(within(info).getByText('本轮词语')).toBeInTheDocument();
    expect(within(info).getByTestId(TESTIDS.fibIdentityWord)).toHaveTextContent('电子榨菜');
    expect(within(info).queryByText('阵营')).toBeNull();
    // The plate names the role; screen readers hear the word as the dialog's description.
    expect(screen.getByRole('dialog', { name: '瞎掰王' })).toHaveAccessibleDescription('电子榨菜');
    // The skill box does not repeat the word as a section.
    expect(screen.getByRole('region', { name: '角色说明' })).not.toHaveTextContent('本轮词语');
    expect(screen.getByTestId(TESTIDS.fibIdentityPinyin)).toHaveTextContent('diàn zǐ zhà cài');
  });

  it('cannot be dismissed with Escape: only 「知道了」 acknowledges', async () => {
    const roleViewing = viewing({ entrance: 'review' });
    renderReveal(createViewingView(false), roleViewing);

    await userEvent.keyboard('{Escape}');
    expect(roleViewing.close).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId(TESTIDS.roleCardConfirmButton));
    expect(roleViewing.close).toHaveBeenCalledTimes(1);
  });
});

describe('FibKing public view', () => {
  function renderPublic(view: FibRoundView, onClose = vi.fn()) {
    render(
      <RoleIntroSheet
        open
        role={toFibPublicViewData(view)}
        onClose={onClose}
        testId={TESTIDS.fibIdentityModal}
        nameTestId={TESTIDS.fibIdentityRole}
      />,
    );
    return onClose;
  }

  it('shows the word and definition without a player role to a spectator', () => {
    renderPublic({
      phase: 'ongoing',
      roundId: 'round-1',
      viewerSeat: null,
      viewerRole: null,
      word: '山谷',
      definition: ENDED_VIEW.definition,
      guesserSeat: 0,
      honestSeat: null,
      guesses: [],
    });

    expect(screen.getByText('本轮题目')).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.fibIdentityRole)).toHaveTextContent('观战视角');
    expect(screen.getByTestId(TESTIDS.fibIdentityWord)).toHaveTextContent('山谷');
    expect(screen.getByTestId(TESTIDS.fibIdentityCoreMeaning)).toHaveTextContent(
      '两山之间低洼而且狭长的自然地形区域。',
    );
  });

  it('reveals every assignment after the round ends and closes with Escape', async () => {
    const onClose = renderPublic(ENDED_VIEW);

    expect(screen.getByTestId(TESTIDS.fibIdentityRole)).toHaveTextContent('公开结果');
    expect(screen.getByText('1号 · 大聪明')).toBeInTheDocument();
    expect(screen.getByText('2号 · 老实人')).toBeInTheDocument();
    expect(screen.getByText('其余座位 · 瞎掰王')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("refuses a seated player's live round: that is the reveal", () => {
    expect(() => toFibPublicViewData(createOngoingView('honest'))).toThrow('FAIL-FAST');
  });
});
