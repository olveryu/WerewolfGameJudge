import { secrethitlerActionId } from '@game-judge/game-engine/games/secrethitler/public';
import { getSecrethitlerViewModel } from '@game-judge/game-engine/games/secrethitler/public';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';

import { PanelDialog } from '@/components/PanelDialog';
import { BoardStatusPreview } from '@/test-utils/boardStatus';
import {
  buildSecrethitlerPhaseStates,
  completeSecrethitlerTestVote,
  sendSecrethitlerSeatCommand,
} from '@/test-utils/secrethitlerState';
import { wholeText } from '@/test-utils/wholeText';

import { SecrethitlerMatchDetails } from '../SecrethitlerHistory';
import { buildSecrethitlerBoardStatus } from '../SecrethitlerRoomScreen';

const states = buildSecrethitlerPhaseStates();

/** The details render where the room renders them: inside the record dialog, whose tab row holds the section tabs. */
function renderInRecordPanel(details: ReactElement) {
  return render(details, {
    wrapper: ({ children }) => (
      <PanelDialog
        open
        title="对局记录"
        height="expandable"
        unsavedChanges={null}
        onClose={vi.fn()}
        footer={null}
      >
        {children}
      </PanelDialog>
    ),
  });
}

it('omits the recent result from the record while retaining it on room tracks', () => {
  const fixture = states.get('election');
  if (fixture === undefined) throw new Error('Missing election');
  const state = { ...fixture, lastPublicResult: { kind: 'veto', approved: true } } as const;
  const view = getSecrethitlerViewModel(state, null);
  const { unmount } = renderInRecordPanel(
    <SecrethitlerMatchDetails state={state} view={view} mySeat={null} />,
  );
  expect(screen.queryByText(/最近结果/)).not.toBeInTheDocument();
  unmount();
  render(
    <BoardStatusPreview
      status={buildSecrethitlerBoardStatus({
        state,
        view,
        actionMessage: null,
        remainingSeconds: null,
      })}
    />,
  );
  expect(screen.getByText('最近结果 · 总统同意否决')).toBeInTheDocument();
});

it('shows passed public votes with counts and individual ballots', () => {
  const state = states.get('legislativePresident');
  if (state === undefined || state.phase.kind !== 'legislativePresident')
    throw new Error('Missing president phase');
  renderInRecordPanel(
    <SecrethitlerMatchDetails
      state={state}
      view={getSecrethitlerViewModel(state, state.phase.presidentSeat)}
      mySeat={state.phase.presidentSeat}
    />,
  );
  expect(screen.getByText('通过')).toBeInTheDocument();
  expect(screen.getByText(/赞成 8 · 反对 0/)).toBeInTheDocument();
  expect(
    within(screen.getByRole('list', { name: '逐人投票' })).getAllByRole('listitem'),
  ).toHaveLength(8);
});

it('shows rejected secret votes as counts without individual ballots', () => {
  let state = states.get('election');
  if (state === undefined || state.phase.kind !== 'election') throw new Error('Missing election');
  const view = getSecrethitlerViewModel(state, state.phase.presidentSeat);
  const chancellor = view.eligibleChancellorSeats[0];
  if (chancellor === undefined) throw new Error('Missing chancellor');
  const presidentSeat = state.phase.presidentSeat;
  state = { ...state, config: { ...state.config, voteMode: 'secret' } };
  state = sendSecrethitlerSeatCommand(state, presidentSeat, {
    actionId: secrethitlerActionId(state),
    type: 'secrethitler.government.preselect',
    chancellorSeatId: chancellor,
  });
  if (state.phase.kind !== 'election') throw new Error('Expected election after preselection');
  state = sendSecrethitlerSeatCommand(state, state.phase.presidentSeat, {
    actionId: secrethitlerActionId(state),
    type: 'secrethitler.government.nominate',
    chancellorSeatId: chancellor,
  });
  for (const seat of state.livingSeats)
    state = sendSecrethitlerSeatCommand(state, seat, {
      actionId: secrethitlerActionId(state),
      type: 'secrethitler.government.castVote',
      vote: 'nein',
    });
  state = completeSecrethitlerTestVote(state);
  renderInRecordPanel(
    <SecrethitlerMatchDetails state={state} view={getSecrethitlerViewModel(state, 0)} mySeat={0} />,
  );
  expect(screen.getByText('未通过')).toBeInTheDocument();
  expect(screen.getByText('赞成 0 · 反对 8')).toBeInTheDocument();
  expect(screen.getByText('暗投模式不公布逐人票')).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: '逐人投票' })).not.toBeInTheDocument();
});

it('shows only submission progress during an active vote, never the viewer’s own ballot', () => {
  const fixture = states.get('voting');
  if (fixture === undefined || fixture.phase.kind !== 'voting') throw new Error('Missing voting');
  const state = {
    ...fixture,
    phase: { ...fixture.phase, votes: { 0: 'ja', 1: 'nein' } },
  } as const;
  const { rerender } = renderInRecordPanel(
    <SecrethitlerMatchDetails state={state} view={getSecrethitlerViewModel(state, 0)} mySeat={0} />,
  );
  expect(screen.getByText('已投 2/8')).toBeInTheDocument();
  expect(screen.getByText(wholeText('未投票：3号 4号 5号 6号 7号 8号'))).toBeInTheDocument();
  // Seat 1 voted ja: the ballot stays in the vote dialog, as in Avalon.
  expect(screen.queryByText(/你投了/)).not.toBeInTheDocument();
  expect(screen.queryByText(/赞成|反对/)).not.toBeInTheDocument();
  expect(screen.queryByRole('list', { name: '逐人投票' })).not.toBeInTheDocument();
  rerender(
    <SecrethitlerMatchDetails state={state} view={getSecrethitlerViewModel(state, 2)} mySeat={2} />,
  );
  expect(screen.getByText('已投 2/8')).toBeInTheDocument();
  expect(screen.queryByText(/你投了/)).not.toBeInTheDocument();
  const complete = {
    ...state,
    phase: {
      ...state.phase,
      votes: { 0: 'ja', 1: 'nein', 2: 'ja', 3: 'ja', 4: 'ja', 5: 'ja', 6: 'ja', 7: 'ja' },
    },
  } as const;
  rerender(
    <SecrethitlerMatchDetails
      state={complete}
      view={getSecrethitlerViewModel(complete, null)}
      mySeat={null}
    />,
  );
  expect(screen.getByText('等待揭晓')).toBeInTheDocument();
  expect(screen.queryByText(/未投票：/)).not.toBeInTheDocument();
  expect(screen.queryByRole('list', { name: '逐人投票' })).not.toBeInTheDocument();
});

it('switches between policy and president records without mixing their order', async () => {
  const state = states.get('election');
  if (state === undefined) throw new Error('Missing election');
  const view = getSecrethitlerViewModel(state, null);
  const withRecords = {
    ...view,
    history: {
      ...view.history,
      policies: [
        { policy: 'liberal', source: 'government' },
        { policy: 'fascist', source: 'chaos' },
      ],
      actions: [{ action: 'investigate', presidentSeat: 0, targetSeat: 1 }],
    },
  } as const;
  renderInRecordPanel(<SecrethitlerMatchDetails state={state} view={withRecords} mySeat={null} />);
  await userEvent.click(screen.getByRole('tab', { name: '政策记录' }));
  expect(screen.getByRole('tab', { name: '政策记录' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('第 1 张 · 自由派政策')).toBeInTheDocument();
  expect(screen.getByText('第 2 张 · 法西斯政策')).toBeInTheDocument();
  expect(screen.getByText('三次失败自动施行')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab', { name: '总统行动' }));
  expect(screen.getByRole('heading', { name: '调查' })).toBeInTheDocument();
  expect(screen.getByText('总统 1 号 · 目标 2 号')).toBeInTheDocument();
  expect(screen.queryByText('第 1 张 · 自由派政策')).not.toBeInTheDocument();
});

it('shows an empty state for each record category before any government is formed', async () => {
  const state = states.get('election');
  if (state === undefined) throw new Error('Missing election');
  renderInRecordPanel(
    <SecrethitlerMatchDetails
      state={state}
      view={getSecrethitlerViewModel(state, null)}
      mySeat={null}
    />,
  );
  expect(screen.getByText('暂无政府投票记录。')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab', { name: '政策记录' }));
  expect(screen.getByText('暂无政策记录。')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab', { name: '总统行动' }));
  expect(screen.getByText('暂无总统行动记录。')).toBeInTheDocument();
});
