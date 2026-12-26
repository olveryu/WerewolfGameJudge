import { secrethitlerActionId } from '@game-judge/game-engine/games/secrethitler/public';
import {
  getSecrethitlerViewModel,
  type SecrethitlerState,
} from '@game-judge/game-engine/games/secrethitler/public';
import {
  act,
  fireEvent,
  render as renderUi,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import type { ReactElement } from 'react';

import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight } from '@/components/keyPress';
import type { ReadyRoomSubmitOptions } from '@/features/room/controllers/useReadyRoomSession';
import { taskSubmit, useRoomTasks } from '@/features/room/hooks/useRoomTasks';
import { liveKeyGroupWrapper } from '@/test-utils/keyGroup';
import { assertRoomKeyKind, pressKeySpec, pressRoomKey, testKeyGroup } from '@/test-utils/keyGroup';
import {
  buildSecrethitlerPhaseStates,
  secrethitlerTestScreen,
  sendSecrethitlerSeatCommand,
} from '@/test-utils/secrethitlerState';
import { alertStore, dismissAlert } from '@/utils/alert';

import { getRolePortrait } from '../../assets/roleAvatars';
import {
  secrethitlerPolicyFascistImage,
  secrethitlerPolicyLiberalImage,
} from '../../assets/secrethitlerPolicyImages';
import { useSecrethitlerNightInteraction } from '../hooks/useSecrethitlerNightInteraction';
import { useSecrethitlerPrivateActions } from '../hooks/useSecrethitlerRoomState';
import { SecrethitlerActionSheet } from '../SecrethitlerActionSheet';
import { governmentTask } from '../secrethitlerPresentation';

/** The room's key group as `RoomShell` provides it; a test moves it into flight and rerenders. */
const roomFlight: KeyGroupFlight = IDLE_KEY_GROUP_FLIGHT;
const RoomKeys = liveKeyGroupWrapper(() => roomFlight, '房间');
const render = (ui: ReactElement) => renderUi(ui, { wrapper: RoomKeys });

const states = buildSecrethitlerPhaseStates();
function pressAlertConfirm(): void {
  const body = alertStore.getSnapshot()?.body;
  if (body?.kind !== 'keys' || body.keys.confirm === undefined) {
    throw new Error('Missing alert confirm key');
  }
  const { confirm } = body.keys;
  act(() => confirm.onPress());
}

async function confirmLabeled(label: string): Promise<void> {
  expect(alertStore.getSnapshot()).toMatchObject({
    title: `${label}？`,
    body: { kind: 'keys', keys: { dismiss: { label: '取消' }, confirm: { label: '确定' } } },
  });
  pressAlertConfirm();
}

afterEach(() => {
  const alert = alertStore.getSnapshot();
  if (alert !== null) dismissAlert(alert.generation);
  vi.restoreAllMocks();
});
function fixture(phase: SecrethitlerState['phase']['kind']) {
  const state = states.get(phase);
  if (state === undefined) throw new Error(`Missing ${phase}`);
  return state;
}

function props(state: SecrethitlerState, seat: number | null) {
  return {
    ...secrethitlerTestScreen(state, seat),
    controlledSeat: seat,
    submit: vi.fn(async () => true),
    closeAction: vi.fn(),
  };
}

it.each(['executive', 'election'] as const)(
  'retires the %s task on the authoritative echo, for the president only',
  async (kind) => {
    const state = fixture(kind);
    const send = vi
      .fn<
        (
          _label: string,
          _command: { type: string },
          _options: ReadyRoomSubmitOptions,
        ) => Promise<boolean>
      >()
      .mockRejectedValueOnce(new Error('private-power'))
      .mockResolvedValue(true);
    const { phase } = state;
    if (phase.kind !== 'executive' && phase.kind !== 'election')
      throw new Error('expected president');
    const seat = phase.presidentSeat;
    const other = props(state, (seat + 1) % state.config.numberOfPlayers);
    expect(governmentTask(other.state, other.viewModel)).toBeNull();
    const { result, rerender } = renderHook(
      (current: SecrethitlerState) => {
        const input = props(current, seat);
        const tasks = useRoomTasks(
          {
            roomId: 'room',
            roomCode: '1234',
            gameType: 'secrethitler',
            revision: 1,
            viewer: { seat, isHost: false, userId: 'president' },
            controlledSeat: null,
            commands: testKeyGroup(),
            connection: { status: { kind: 'live' }, pendingDurableCount: 0, onRetryNow: vi.fn() },
          },
          [governmentTask(input.state, input.viewModel)],
        );
        const submit = taskSubmit(send, tasks);
        const controls = useSecrethitlerPrivateActions(
          input.state,
          submit,
          input.viewModel,
          seat,
          tasks.find((task) => task.entry === 'seat'),
        );
        return { task: tasks[0]!, controls };
      },
      { initialProps: state },
    );
    const first = result.current.task;
    expect(first.entry).toBe(kind === 'executive' ? 'seat' : 'zone');
    const id = first.begin();
    expect(id).toBeTruthy();
    rerender({ ...state });
    expect(result.current.task.begin()).toBe(id);
    const actionId = secrethitlerActionId(state);
    const target = state.livingSeats.find(
      (candidate) => candidate !== seat && !state.investigatedSeats.includes(candidate),
    )!;
    if (kind === 'executive') {
      act(() => {
        result.current.controls.handleSeatTap(target);
      });
      const question = result.current.controls.zone.interaction;
      if (question?.kind !== 'confirm' || !question.confirmKey.submit)
        throw new Error('missing power');
      const confirm = question.confirmKey.submit;
      await act(async () => {
        await confirm.action();
      });
      expect(result.current.controls.zone.interaction?.kind).toBe('confirm');
      await act(async () => {
        await confirm.action();
      });
      expect(result.current.controls.zone.interaction).toBeNull();
      expect(send.mock.calls.map(([, command, options]) => [command, options.taskId])).toEqual(
        Array(2).fill([
          { type: 'secrethitler.action.investigate', actionId, targetSeatId: target },
          id,
        ]),
      );
    }
    const next = sendSecrethitlerSeatCommand(
      state,
      seat,
      phase.kind === 'executive'
        ? {
            type: 'secrethitler.action.investigate',
            actionId,
            targetSeatId: target,
          }
        : {
            type: 'secrethitler.government.preselect',
            actionId,
            chancellorSeatId: getSecrethitlerViewModel(state, seat).eligibleChancellorSeats[0]!,
          },
    );
    rerender(next);
    expect(first.isCurrent()).toBe(false);
    expect(result.current.task.entry).toBe(kind === 'executive' ? 'result' : 'zone');
    expect(result.current.task.begin()).not.toBe(id);
    const spectator = props(next, null);
    expect(governmentTask(spectator.state, spectator.viewModel)).toBeNull();
  },
);

it('preselects an eligible chancellor and explains why the president cannot be selected', async () => {
  const state = fixture('election');
  if (state.phase.kind !== 'election') throw new Error('Expected election');
  const input = props(state, state.phase.presidentSeat);
  const candidate = input.viewModel.eligibleChancellorSeats[0];
  if (candidate === undefined) throw new Error('Missing eligible candidate');
  render(<SecrethitlerActionSheet open screen={input} />);
  expect(
    screen.getByTestId(`secrethitler-nomination-row-${state.phase.presidentSeat}`),
  ).toBeDisabled();
  expect(screen.getByText('总统不能提名自己')).toBeVisible();
  expect(
    screen.getByTestId(`secrethitler-nomination-row-${state.phase.presidentSeat}`),
  ).toHaveAccessibleName(/你 总统 总统不能提名自己/);
  fireEvent.click(screen.getByTestId(`secrethitler-nomination-row-${candidate}`));
  fireEvent.click(screen.getByTestId('secrethitler-nomination-confirm'));
  expect(input.submit).toHaveBeenCalledWith(
    '预选总理',
    {
      actionId: secrethitlerActionId(state),
      type: 'secrethitler.government.preselect',
      chancellorSeatId: candidate,
    },
    { actionKey: 'secrethitler-nominate', controlledSeat: state.phase.presidentSeat },
  );
  await waitFor(() => expect(input.closeAction).toHaveBeenCalled());
});

it.each(['preselect', 'final'])('resets the %s candidate if reopened during exit', async (step) => {
  let state = fixture('election');
  if (state.phase.kind !== 'election') throw new Error('Expected election');
  const president = state.phase.presidentSeat;
  const [locked, draft, next] = getSecrethitlerViewModel(state, president).eligibleChancellorSeats;
  if (locked === undefined || draft === undefined || next === undefined)
    throw new Error('Expected three candidates');
  const final = step === 'final';
  if (final)
    state = sendSecrethitlerSeatCommand(state, president, {
      type: 'secrethitler.government.preselect',
      actionId: secrethitlerActionId(state),
      chancellorSeatId: locked,
    });
  const input = props(state, president);
  const sheet = (open: boolean) => <SecrethitlerActionSheet open={open} screen={input} />;
  const view = render(sheet(true));
  const row = (seat: number) => screen.getByTestId(`secrethitler-nomination-row-${seat}`);
  const selected = () =>
    state.livingSeats.filter((seat) => row(seat).getAttribute('aria-checked') === 'true');
  const confirm = () => screen.getByTestId('secrethitler-nomination-confirm');
  if (final) fireEvent.click(row(locked));
  fireEvent.click(row(draft));
  const old = confirm();
  view.rerender(sheet(false));
  expect(selected()).toEqual([draft]);
  view.rerender(sheet(true));
  expect(selected()).toEqual(final ? [locked] : []);
  fireEvent.click(old);
  expect(input.submit).not.toHaveBeenCalled();
  if (final) fireEvent.click(row(locked));
  else expect(confirm()).toBeDisabled();
  fireEvent.click(row(next));
  fireEvent.click(confirm());
  expect(input.submit).toHaveBeenCalledTimes(1);
  expect(input.submit).toHaveBeenCalledWith(
    final ? '提名总理' : '预选总理',
    {
      type: final ? 'secrethitler.government.nominate' : 'secrethitler.government.preselect',
      actionId: secrethitlerActionId(state),
      chancellorSeatId: next,
    },
    { actionKey: 'secrethitler-nominate', controlledSeat: president },
  );
  await waitFor(() => expect(input.closeAction).toHaveBeenCalledTimes(1));
});

it('does not let a delayed success close a reopened picker', async () => {
  const state = fixture('election');
  if (state.phase.kind !== 'election') throw new Error('Expected election');
  const input = props(state, state.phase.presidentSeat);
  const [candidate] = input.viewModel.eligibleChancellorSeats;
  if (candidate === undefined) throw new Error('Expected candidate');
  let finish: () => void = () => {
    throw new Error('Expected pending submission');
  };
  input.submit.mockImplementationOnce(
    () =>
      new Promise<boolean>((resolve) => {
        finish = () => resolve(true);
      }),
  );
  const view = render(<SecrethitlerActionSheet open screen={input} />);
  fireEvent.click(screen.getByTestId(`secrethitler-nomination-row-${candidate}`));
  fireEvent.click(screen.getByTestId('secrethitler-nomination-confirm'));
  expect(input.submit).toHaveBeenCalledTimes(1);
  view.rerender(<SecrethitlerActionSheet open={false} screen={input} />);
  view.rerender(<SecrethitlerActionSheet open screen={input} />);
  expect(screen.getByTestId(`secrethitler-nomination-row-${candidate}`)).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await act(async () => finish());
  expect(input.closeAction).not.toHaveBeenCalled();
});

it('starts final nomination with the preselection and preserves a failed submission for retry', async () => {
  let state = fixture('election');
  if (state.phase.kind !== 'election') throw new Error('Expected election');
  const president = state.phase.presidentSeat;
  const candidates = getSecrethitlerViewModel(state, president).eligibleChancellorSeats;
  const first = candidates[0];
  const second = candidates[1];
  if (first === undefined || second === undefined) throw new Error('Expected two candidates');
  state = sendSecrethitlerSeatCommand(state, president, {
    actionId: secrethitlerActionId(state),
    type: 'secrethitler.government.preselect',
    chancellorSeatId: first,
  });
  const input = props(state, president);
  input.submit.mockResolvedValue(false);
  render(<SecrethitlerActionSheet open screen={input} />);
  const firstRow = screen.getByTestId(`secrethitler-nomination-row-${first}`);
  const secondRow = screen.getByTestId(`secrethitler-nomination-row-${second}`);
  expect(firstRow).toHaveAttribute('aria-checked', 'true');
  fireEvent.click(secondRow);
  expect(secondRow).toHaveAttribute('aria-checked', 'false');
  fireEvent.click(firstRow);
  fireEvent.click(secondRow);
  fireEvent.click(screen.getByTestId('secrethitler-nomination-confirm'));
  await waitFor(() => expect(input.submit).toHaveBeenCalled());
  expect(input.submit).toHaveBeenCalledWith(
    '提名总理',
    {
      actionId: secrethitlerActionId(state),
      type: 'secrethitler.government.nominate',
      chancellorSeatId: second,
    },
    { actionKey: 'secrethitler-nominate', controlledSeat: president },
  );
  expect(input.closeAction).not.toHaveBeenCalled();
  expect(secondRow).toHaveAttribute('aria-checked', 'true');
});

it('views first-night information through the shared confirmation and acknowledgement flow', async () => {
  const state = fixture('night');
  const viewerSeat = Object.entries(state.identities).find(
    ([, identity]) => identity === 'fascist',
  )?.[0];
  if (viewerSeat === undefined) throw new Error('Missing fascist');
  const seat = Number(viewerSeat);
  const submit = vi.fn(async () => true);
  const { result } = renderHook(() =>
    useSecrethitlerNightInteraction({
      ...secrethitlerTestScreen(state, seat),
      userId: 'player',
      roomId: 'room',
      effectiveSeat: seat,
      controlledSeat: null,
      submit,
      narration: { isAudioPlaying: state.isAudioPlaying, isResumeDue: false },
      commands: testKeyGroup(),
      connection: { status: { kind: 'live' }, pendingDurableCount: 0 },
    }),
  );
  const viewAction = result.current.actions[0];
  assertRoomKeyKind(viewAction, 'ready');
  expect(viewAction.label).toBe('查看夜间信息');
  act(() => pressRoomKey(viewAction));
  const question = result.current.interaction;
  expect(question).toMatchObject({
    kind: 'confirm',
    title: '查看夜间信息？',
    confirmLabel: '查看',
  });
  if (question?.kind !== 'confirm') throw new Error('Expected the view question');
  await act(() => pressKeySpec(question.confirmKey));
  const notice = result.current.interaction;
  expect(notice).toMatchObject({ kind: 'notice', title: '坏人互认' });
  if (notice?.kind !== 'notice') throw new Error('Expected the night notice');
  expect(notice.text).toContain('仅你获准查看');
  expect(submit).not.toHaveBeenCalled();
  await act(() => pressKeySpec(notice.acknowledgeKey));
  expect(submit).toHaveBeenCalledWith(
    '查看夜间信息',
    expect.objectContaining({
      type: 'secrethitler.step.submit',
      gameSequence: state.gameSequence,
    }),
    expect.objectContaining({ controlledSeat: null, durable: true }),
  );
});

it('shows hands only to their authorized office and submits the actual available policy', async () => {
  const state = fixture('legislativePresident');
  if (state.phase.kind !== 'legislativePresident') throw new Error('Expected hand');
  const input = props(state, state.phase.presidentSeat);
  const rendered = render(<SecrethitlerActionSheet open screen={input} />);
  expect(screen.getByRole('dialog', { name: '查看并弃牌' })).toHaveClass('decision-dialog');
  expect(screen.queryByRole('button', { name: '关闭' })).not.toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(input.closeAction).not.toHaveBeenCalled();
  const policy = state.phase.hand[0];
  if (policy === undefined) throw new Error('Missing policy');
  const label = `弃置${policy === 'liberal' ? '自由派' : '法西斯'}政策`;
  // Duplicate policies share the label, so address the first card by its indexed testid.
  const card = screen.getByTestId(`secrethitler-policy-discard-${policy}-0`);
  expect(card).toHaveAccessibleName(label);
  fireEvent.click(card);
  expect(input.submit).not.toHaveBeenCalled();
  await confirmLabeled(label);
  expect(input.submit).toHaveBeenCalledWith(
    label,
    { actionId: secrethitlerActionId(state), type: 'secrethitler.policy.presidentDiscard', policy },
    { actionKey: 'secrethitler-policy-discard-0', controlledSeat: state.phase.presidentSeat },
  );
  await waitFor(() => expect(input.closeAction).toHaveBeenCalled());
  rendered.rerender(
    <SecrethitlerActionSheet open screen={props(state, state.phase.chancellorSeat)} />,
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('keeps a failed secret ballot submission open for retry', async () => {
  const state = fixture('voting');
  const input = props(state, 1);
  input.submit.mockResolvedValue(false);
  render(<SecrethitlerActionSheet open screen={input} />);
  fireEvent.click(screen.getByRole('button', { name: '反对' }));
  await waitFor(() => expect(input.submit).toHaveBeenCalled());
  expect(input.closeAction).not.toHaveBeenCalled();
});

it('submits a vote directly and closes after success', async () => {
  const state = fixture('voting');
  const input = props(state, 1);
  render(<SecrethitlerActionSheet open screen={input} />);
  expect(screen.getByRole('dialog', { name: '秘密投票' })).toHaveClass('decision-dialog');
  fireEvent.click(screen.getByTestId('secrethitler-vote-yes'));
  expect(input.submit).toHaveBeenCalledWith(
    '赞成',
    { actionId: secrethitlerActionId(state), type: 'secrethitler.government.castVote', vote: 'ja' },
    { actionKey: 'secrethitler-vote-ja', controlledSeat: 1 },
  );
  await waitFor(() => expect(input.closeAction).toHaveBeenCalled());
});

it('locks both choices when the vote deadline has passed', () => {
  const state = fixture('voting');
  if (state.phase.kind !== 'voting') throw new Error('Expected voting');
  const input = props(
    {
      ...state,
      phase: {
        ...state.phase,
        votes: { 0: 'ja', 1: 'nein', 2: 'ja', 3: 'ja', 4: 'ja', 5: 'ja', 6: 'ja', 7: 'ja' },
        deadlineAt: Date.now() - 1000,
      },
    },
    1,
  );
  render(<SecrethitlerActionSheet open screen={input} />);
  expect(screen.getByRole('timer')).toHaveTextContent('揭晓中…');
  expect(screen.getByRole('button', { name: '赞成' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '反对' })).toBeDisabled();
});

it('renders vote choice cards with distinct images and no ballot selected yet', () => {
  const state = fixture('voting');
  render(<SecrethitlerActionSheet open screen={props(state, 1)} />);
  const yes = screen.getByTestId('secrethitler-vote-yes');
  const no = screen.getByTestId('secrethitler-vote-no');
  expect(yes).toHaveAttribute('aria-pressed', 'false');
  expect(no).toHaveAttribute('aria-pressed', 'false');
  const yesSrc = yes.querySelector('img')?.getAttribute('src');
  const noSrc = no.querySelector('img')?.getAttribute('src');
  expect(yesSrc).toBeTruthy();
  expect(noSrc).toBeTruthy();
  expect(yesSrc).not.toBe(noSrc);
});

it.each([
  ['voting', 1, ['secrethitler-vote-yes', 'secrethitler-vote-no']],
  ['vetoResponse', null, ['secrethitler-veto-approve', 'secrethitler-veto-reject']],
] as const)(
  'draws the %s answers as cards in the body and only 关闭 in the keys row',
  (phase, fixedSeat, cardIds) => {
    const state = fixture(phase);
    const seat =
      fixedSeat ?? (state.phase.kind === 'vetoResponse' ? state.phase.presidentSeat : null);
    render(<SecrethitlerActionSheet open screen={props(state, seat)} />);
    const row = document.querySelector('.dialog-keys-row');
    expect(row).toHaveAttribute('data-layout', 'quiet');
    expect(row?.querySelectorAll('button')).toHaveLength(1);
    expect(row).toHaveTextContent('关闭');
    for (const cardId of cardIds) {
      const card = screen.getByTestId(cardId);
      expect(card).toHaveClass('choice-card');
      expect(row?.contains(card)).toBe(false);
    }
  },
);

it('acknowledges a policy peek with the one filled key', () => {
  const base = fixture('executive');
  if (base.phase.kind !== 'executive') throw new Error('Expected an executive power');
  // The fixture's first power may not be the peek; the dialog reads only the power and preview.
  const state: SecrethitlerState = {
    ...base,
    phase: { ...base.phase, power: 'policyPeek', preview: ['liberal', 'fascist', 'fascist'] },
  };
  if (state.phase.kind !== 'executive') throw new Error('Expected an executive power');
  render(<SecrethitlerActionSheet open screen={props(state, state.phase.presidentSeat)} />);
  const acknowledge = screen.getByTestId('secrethitler-policy-peek-acknowledge');
  expect(acknowledge).toHaveTextContent('知道了');
  expect(acknowledge).toHaveAttribute('data-variant', 'primary');
});

it('renders one policy card per policy in the hand, with the matching art and no selection state', () => {
  const state = fixture('legislativePresident');
  if (state.phase.kind !== 'legislativePresident') throw new Error('Expected hand');
  render(<SecrethitlerActionSheet open screen={props(state, state.phase.presidentSeat)} />);
  // The sheet renders through a portal, so query the document, not the render container.
  const cards = [...document.querySelectorAll('.choice-card')];
  const hand = state.phase.hand;
  expect(cards).toHaveLength(hand.length);
  cards.forEach((card, index) => {
    const policy = hand[index];
    if (policy === undefined) throw new Error('Missing policy');
    expect(card).not.toHaveAttribute('aria-pressed');
    expect(card.querySelector('img')?.getAttribute('src')).toBe(
      policy === 'liberal' ? secrethitlerPolicyLiberalImage : secrethitlerPolicyFascistImage,
    );
  });
});

it('maps each policy in a mixed hand to its own art', () => {
  const base = fixture('legislativePresident');
  if (base.phase.kind !== 'legislativePresident') throw new Error('Expected hand');
  const presidentSeat = base.phase.presidentSeat;
  // The deterministic fixture hand is all fascist, so override it to cover the liberal branch too.
  const state: SecrethitlerState = {
    ...base,
    phase: { ...base.phase, hand: ['liberal', 'fascist', 'liberal'] },
  };
  render(<SecrethitlerActionSheet open screen={props(state, presidentSeat)} />);
  const cards = [...document.querySelectorAll('.choice-card')];
  expect(cards).toHaveLength(3);
  const expected = [
    secrethitlerPolicyLiberalImage,
    secrethitlerPolicyFascistImage,
    secrethitlerPolicyLiberalImage,
  ];
  cards.forEach((card, index) => {
    const src = expected[index];
    if (src === undefined) throw new Error('Missing expected art');
    expect(card.querySelector('img')?.getAttribute('src')).toBe(src);
  });
});

it('submits the chancellor enact command for the tapped policy card', async () => {
  const state = fixture('legislativeChancellor');
  if (state.phase.kind !== 'legislativeChancellor') throw new Error('Expected hand');
  const input = props(state, state.phase.chancellorSeat);
  render(<SecrethitlerActionSheet open screen={input} />);
  expect(screen.getByRole('dialog', { name: '查看并施政' })).toHaveClass('decision-dialog');
  const policy = state.phase.hand[0];
  if (policy === undefined) throw new Error('Missing policy');
  const label = `施行${policy === 'liberal' ? '自由派' : '法西斯'}政策`;
  const card = screen.getByTestId(`secrethitler-policy-enact-${policy}-0`);
  expect(card).toHaveAccessibleName(label);
  fireEvent.click(card);
  expect(input.submit).not.toHaveBeenCalled();
  await confirmLabeled(label);
  expect(input.submit).toHaveBeenCalledWith(
    label,
    {
      actionId: secrethitlerActionId(state),
      type: 'secrethitler.policy.chancellorResolve',
      action: 'enact',
      policy,
    },
    { actionKey: 'secrethitler-policy-enact-0', controlledSeat: state.phase.chancellorSeat },
  );
  await waitFor(() => expect(input.closeAction).toHaveBeenCalled());
});

it.each([
  ['同意否决', true],
  ['拒绝否决', false],
] as const)('confirms %s before submitting', async (label, approve) => {
  const state = fixture('vetoResponse');
  if (state.phase.kind !== 'vetoResponse') throw new Error('Expected veto response');
  const input = props(state, state.phase.presidentSeat);
  render(<SecrethitlerActionSheet open screen={input} />);
  fireEvent.click(screen.getByRole('button', { name: label }));
  expect(input.submit).not.toHaveBeenCalled();
  await confirmLabeled(label);
  expect(input.submit).toHaveBeenCalledWith(
    label,
    { actionId: secrethitlerActionId(state), type: 'secrethitler.policy.vetoRespond', approve },
    {
      actionKey: `secrethitler-veto-${approve ? 'approve' : 'reject'}`,
      controlledSeat: state.phase.presidentSeat,
    },
  );
});

it('confirms a veto request before submitting and keeps the hand after a failed submission', async () => {
  const state = fixture('legislativeChancellor');
  if (state.phase.kind !== 'legislativeChancellor') throw new Error('Expected chancellor hand');
  const input = props({ ...state, fascistPolicies: 5 }, state.phase.chancellorSeat);
  input.submit.mockResolvedValue(false);
  render(<SecrethitlerActionSheet open screen={input} />);
  fireEvent.click(screen.getByRole('button', { name: '请求否决' }));
  expect(input.submit).not.toHaveBeenCalled();
  await confirmLabeled('请求否决');
  expect(input.submit).toHaveBeenCalledWith(
    '请求否决',
    {
      actionId: secrethitlerActionId(state),
      type: 'secrethitler.policy.chancellorResolve',
      action: 'veto',
    },
    { actionKey: 'secrethitler-veto-request', controlledSeat: state.phase.chancellorSeat },
  );
  expect(input.closeAction).not.toHaveBeenCalled();
});

it('shows the cast ballot as selected and keeps the other card unselected', () => {
  let state = fixture('voting');
  state = sendSecrethitlerSeatCommand(state, 1, {
    actionId: secrethitlerActionId(state),
    type: 'secrethitler.government.castVote',
    vote: 'ja',
  });
  render(<SecrethitlerActionSheet open screen={props(state, 1)} />);
  expect(screen.getByTestId('secrethitler-vote-yes')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByTestId('secrethitler-vote-no')).toHaveAttribute('aria-pressed', 'false');
});

describe('first-night portrait for the host controlling a seat', () => {
  // The step is projected for one seat only: the controlled seat's view is that seat's view.
  function controlling(identity: 'fascist' | 'liberal') {
    const state = fixture('night');
    const seatKey = Object.entries(state.identities).find(([, value]) => value === identity)?.[0];
    if (seatKey === undefined) throw new Error(`[FAIL-FAST] Missing ${identity}`);
    const seat = Number(seatKey);
    return renderHook(() =>
      useSecrethitlerNightInteraction({
        ...secrethitlerTestScreen(state, seat),
        userId: 'host',
        roomId: 'room',
        effectiveSeat: seat,
        controlledSeat: seat,
        submit: vi.fn(async () => true),
        narration: { isAudioPlaying: state.isAudioPlaying, isResumeDue: false },
        commands: testKeyGroup(),
        connection: { status: { kind: 'live' }, pendingDurableCount: 0 },
      }),
    );
  }

  it('shows a fascist’s recognition with the fascist portrait', () => {
    const { result } = controlling('fascist');
    expect(result.current.heading).toEqual({
      title: '坏人互认',
      portrait: getRolePortrait('fascist'),
      illustration: { drawing: 'lens' },
    });
  });

  it('shows no portrait for a liberal, who takes no part', () => {
    const { result } = controlling('liberal');
    expect(result.current.heading).toEqual({ title: '坏人互认', portrait: null });
  });
});
