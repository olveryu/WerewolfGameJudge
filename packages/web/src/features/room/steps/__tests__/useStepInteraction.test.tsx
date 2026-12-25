import type {
  PresentedAction,
  StepPresentation,
  StepSubmission,
} from '@game-judge/game-engine/platform/steps';
import { STEP_RESULT_ACK_ACTION_KEY } from '@game-judge/game-engine/platform/steps';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { z } from 'zod';

import { toast } from '@/components/AppToaster';
import {
  IDLE_KEY_GROUP_FLIGHT,
  type KeyGroupFlight,
  KeyLook,
  keyLookOf,
  type KeySpec,
} from '@/components/keyPress';
import type { RolePortraitImage } from '@/components/RolePortrait';
import { RoomActionZone } from '@/features/room/components/RoomActionZone';
import { useRoomActionZone } from '@/features/room/hooks/useRoomActionZone';
import { stepOffer, useRoomTasks } from '@/features/room/hooks/useRoomTasks';
import type { RoomNarrationState } from '@/features/room/model/audioPlaybackLock';
import type { RoomPlayerAction } from '@/features/room/model/RoomAction';
import type { RoomZoneInteraction } from '@/features/room/model/RoomActionZone';
import { AUDIO_WAITING_LABEL } from '@/features/room/model/RoomPlayerActions';
import type { LinkStatus } from '@/platform/realtime/types';
import { keyGroupWrapper, roomKeyState, testKeyGroup } from '@/test-utils/keyGroup';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';
import { showNoticeToast } from '@/utils/alertPresets';

import { type StepInteraction, useStepInteraction } from '../useStepInteraction';

vi.mock('@/components/AppToaster', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/utils/alertPresets', () => ({ showNoticeToast: vi.fn() }));

const EMPTY_PRESENTATION: StepPresentation = {
  stepId: 'first',
  serial: 1,
  title: '行动',
  isActor: true,
  portraitRoleId: 'seer',
  message: '请选择',
  actions: [],
  pendingResult: null,
  progress: null,
  deadlineMs: null,
};

/** A stand-in for a game's portrait resolver: one image per role id. */
function portraitOf(roleId: string): RolePortraitImage {
  return { gameType: 'werewolf', roleId, url: `/portraits/${roleId}.webp` };
}

const DIRECT: PresentedAction = {
  kind: 'direct',
  stance: 'commit',
  key: 'confirm',
  label: '执行',
  availability: { kind: 'available' },
};

const VIEW: PresentedAction = {
  kind: 'view',
  stance: 'commit',
  key: 'inspect',
  label: '查看',
  availability: { kind: 'available' },
  content: { title: '夜间信息', text: '内容' },
};

const IDLE_NARRATION: RoomNarrationState = { isAudioPlaying: false, isResumeDue: false };

function pickSeats(key: string, label: string, max: number): PresentedAction {
  return {
    kind: 'pickSeats',
    stance: 'commit',
    key,
    label,
    availability: { kind: 'available' },
    min: 1,
    max,
    seats: [
      { seat: 0, unavailableReason: null },
      { seat: 1, unavailableReason: null },
      { seat: 2, unavailableReason: null },
      { seat: 3, unavailableReason: '不可选' },
    ],
    committed: null,
  };
}

type Kind = RoomZoneInteraction['kind'];

/** The zone interaction of `kind` the hook presents right now. */
function interactionOf<TKind extends Kind>(
  result: { readonly current: StepInteraction },
  kind: TKind,
): Extract<RoomZoneInteraction, { readonly kind: TKind }> {
  const { interaction } = result.current;
  if (interaction === null || interaction.kind !== kind) {
    throw new Error(`Expected a ${kind} interaction, got ${interaction?.kind ?? 'none'}`);
  }
  return interaction as Extract<RoomZoneInteraction, { readonly kind: TKind }>;
}

function pressRoomAction(action: RoomPlayerAction | undefined): void {
  const state = action === undefined ? undefined : roomKeyState(action);
  if (state?.kind !== 'ready') throw new Error('Expected a ready room action');
  act(() => {
    state.onPress();
  });
}

function renderStepInteraction(
  actions: PresentedAction | readonly PresentedAction[],
  options: {
    readonly presentation?: StepPresentation;
    readonly narration?: RoomNarrationState;
    readonly isReadingRoomInformation?: boolean;
    readonly draftIdentity?: { readonly userId: string; readonly roomId: string };
    readonly hasPendingDurable?: boolean;
    readonly status?: LinkStatus;
  } = {},
) {
  const submit = vi.fn<(submission: StepSubmission) => Promise<boolean>>().mockResolvedValue(true);
  const describeConfirmation = vi.fn(() => ({
    title: '确认行动？',
    body: null,
    tone: 'default' as const,
  }));
  const base = options.presentation ?? EMPTY_PRESENTATION;
  const list: readonly PresentedAction[] = Array.isArray(actions)
    ? actions
    : [actions as PresentedAction];
  const presentation = { ...base, actions: list };
  const hook = renderHook(
    ({
      currentPresentation,
      flight,
    }: {
      readonly currentPresentation: StepPresentation;
      readonly flight: KeyGroupFlight;
    }) =>
      useStepInteraction({
        presentation: currentPresentation,
        draftIdentity: options.draftIdentity ?? { userId: 'user-1', roomId: 'room-1' },
        describeConfirmation,
        submit,
        narration: options.narration ?? IDLE_NARRATION,
        ...(options.isReadingRoomInformation === undefined
          ? {}
          : { isReadingRoomInformation: options.isReadingRoomInformation }),
        commands: testKeyGroup(flight),
        connection: {
          status: options.status ?? { kind: 'live' },
          pendingDurableCount: options.hasPendingDurable ? 1 : 0,
        },
        resolvePortrait: portraitOf,
      }),
    { initialProps: { currentPresentation: presentation, flight: IDLE_KEY_GROUP_FLIGHT } },
  );
  return { ...hook, submit, describeConfirmation, presentation };
}

/**
 * Presses a zone key: an open key's click, or a submit key's work as its group runs it — a
 * rejection is the group's to log, and frees the key for a retry.
 */
async function pressKey(key: KeySpec): Promise<void> {
  if (key.submit === undefined) {
    key.onClick();
    return;
  }
  await key.submit.action().catch(() => undefined);
}

/** How a zone key draws under `flight`: unavailable for the step's own reason, else the table. */
function keyLook(
  key: KeySpec,
  flight: KeyGroupFlight = IDLE_KEY_GROUP_FLIGHT,
): KeyLook | 'disabled' {
  if (key.disabled === true) return 'disabled';
  if (key.submit === undefined) return KeyLook.idle;
  return keyLookOf(flight, key.submit.key);
}

const NEXT_STEP = { ...EMPTY_PRESENTATION, stepId: 'second', serial: 2 };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});
afterEach(() => localStorage.clear());

describe('useStepInteraction', () => {
  it('invalidates a retained answer on takeover even when the step and action stay the same', async () => {
    const submit = vi.fn().mockResolvedValue(true);
    const { result, rerender } = renderHook(
      (roomId: string) =>
        useStepInteraction({
          presentation: { ...EMPTY_PRESENTATION, actions: [DIRECT] },
          draftIdentity: { userId: 'host', roomId },
          describeConfirmation: () => ({ title: '确认行动？', body: null, tone: 'default' }),
          submit,
          narration: IDLE_NARRATION,
          commands: testKeyGroup(),
          connection: { status: { kind: 'live' }, pendingDurableCount: 0 },
          resolvePortrait: portraitOf,
        }),
      { initialProps: 'room:1:0' },
    );
    pressRoomAction(result.current.actions[0]);
    const old = interactionOf(result, 'confirm');
    rerender('room:1:1');
    expect(result.current.interaction).toBeNull();
    pressRoomAction(result.current.actions[0]);
    await act(() => pressKey(old.confirmKey));
    act(old.onCancel);
    expect(submit).not.toHaveBeenCalled();
    expect(result.current.interaction?.kind).toBe('confirm');
  });

  it('does not close a reopened question when the first submission resolves late', async () => {
    const { result, submit } = renderStepInteraction(DIRECT);
    let finish!: (accepted: boolean) => void;
    submit.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
    );
    pressRoomAction(result.current.actions[0]);
    const question = interactionOf(result, 'confirm');
    const pending = pressKey(question.confirmKey);
    act(question.onCancel);
    pressRoomAction(result.current.actions[0]);
    await act(async () => {
      finish(true);
      await pending;
    });
    expect(result.current.interaction?.kind).toBe('confirm');
  });

  it('asks a direct action in the zone and submits it on confirm', async () => {
    const { result, submit } = renderStepInteraction(DIRECT);
    expect(result.current.heading).toEqual({ title: '行动', portrait: portraitOf('seer') });
    pressRoomAction(result.current.actions[0]);
    const question = interactionOf(result, 'confirm');
    expect(question).toMatchObject({ context: '行动', title: '确认行动？', confirmLabel: '确定' });
    await act(() => pressKey(question.confirmKey));

    expect(submit).toHaveBeenCalledWith({ stepId: 'first', serial: 1, actionKey: 'confirm' });
    expect(result.current.interaction).toBeNull();
  });

  it('takes seat taps for the step’s only seat action without a key and asks at a full pick', async () => {
    const { result, submit } = renderStepInteraction(pickSeats('choose', '选择座位', 1));
    expect(result.current.actions).toEqual([]);
    expect(result.current.seatHint).toBe('点座位选择座位');
    let consumed = false;
    act(() => {
      consumed = result.current.onSeatTap(2);
    });
    expect(consumed).toBe(true);
    expect(result.current.seatSelection?.selected).toEqual([2]);
    const question = interactionOf(result, 'confirm');
    expect(question.confirmLabel).toBe('确认选择座位');
    await act(() => pressKey(question.confirmKey));

    expect(submit).toHaveBeenCalledWith({
      stepId: 'first',
      serial: 1,
      actionKey: 'choose',
      seats: [2],
    });
    expect(result.current.interaction).toBeNull();
  });

  it('names the other keys in the seat hint when the step also offers some', () => {
    const { result } = renderStepInteraction([pickSeats('choose', '选择座位', 1), DIRECT]);
    expect(result.current.actions.map((action) => action.key)).toEqual(['confirm']);
    expect(result.current.seatHint).toBe('点座位选择座位，或选择下方操作');
  });

  it('answers a tap on an unavailable seat with its reason in a notice toast', () => {
    const { result, submit } = renderStepInteraction(pickSeats('choose', '选择座位', 1));
    act(() => {
      result.current.onSeatTap(3);
    });
    expect(showNoticeToast).toHaveBeenCalledWith('暂不可选', '不可选');
    expect(result.current.seatSelection?.selected).toEqual([]);
    expect(result.current.interaction).toBeNull();
    expect(submit).not.toHaveBeenCalled();
  });

  it('arms one of several seat actions through its key and leaves it through cancel', () => {
    const { result } = renderStepInteraction([
      pickSeats('first', '选择甲', 1),
      pickSeats('second', '选择乙', 1),
    ]);
    expect(result.current.actions.map((action) => action.key)).toEqual(['first', 'second']);
    expect(result.current.seatHint).toBeNull();
    expect(result.current.onSeatTap(2)).toBe(false);

    pressRoomAction(result.current.actions[1]);
    const selecting = interactionOf(result, 'selecting');
    expect(selecting.title).toBe('点座位选择乙');
    expect(selecting.onCancel).not.toBeNull();
    act(() => selecting.onCancel?.());
    expect(result.current.interaction).toBeNull();
    expect(result.current.onSeatTap(2)).toBe(false);
  });

  it('presents the engine-provided reason when an action is unavailable', () => {
    const { result, submit } = renderStepInteraction({
      ...DIRECT,
      availability: { kind: 'unavailable', reason: '本夜无法行动' },
    });
    expect(roomKeyState(result.current.actions[0])).toEqual({
      kind: 'blocked',
      reason: '本夜无法行动',
    });
    expect(submit).not.toHaveBeenCalled();
  });

  it('counts a variable pick with its own confirm key and clears the draft when cancelled', () => {
    const { result } = renderStepInteraction(pickSeats('chooseMany', '选择玩家', 2));
    act(() => {
      result.current.onSeatTap(0);
    });
    const selecting = interactionOf(result, 'selecting');
    expect(selecting).toMatchObject({
      title: '已选 1 人，最多 2 人',
      confirmLabel: '确认选择玩家',
      canConfirm: true,
    });
    act(() => selecting.onConfirm());
    const question = interactionOf(result, 'confirm');
    expect(result.current.seatSelection?.selected).toEqual([0]);
    act(() => question.onCancel());
    expect(result.current.seatSelection?.selected).toEqual([]);
    expect(result.current.interaction).toBeNull();
  });

  it('restores a seat draft after remount for the same room, user and step', () => {
    const action = pickSeats('choose', '选择玩家', 2);
    const first = renderStepInteraction(action);
    act(() => {
      first.result.current.onSeatTap(0);
    });
    first.unmount();

    const second = renderStepInteraction(action);
    expect(second.result.current.seatSelection?.selected).toEqual([0]);
    expect(interactionOf(second.result, 'selecting').canConfirm).toBe(true);
  });

  it('does not restore a seat draft for another user', () => {
    const action = pickSeats('choose', '选择玩家', 2);
    const first = renderStepInteraction(action);
    act(() => {
      first.result.current.onSeatTap(0);
    });
    first.unmount();

    const second = renderStepInteraction(action, {
      draftIdentity: { userId: 'user-2', roomId: 'room-1' },
    });
    expect(second.result.current.seatSelection?.selected).toEqual([]);
  });

  // A stored seat draft is discardable UI state: a slot this build would not write (the schema in
  // useStepInteraction) restores nothing, is logged once with its scope and removed.
  it.each([
    ['a duplicate seat', { actionKey: 'choose', seats: [0, 0] }],
    ['an empty action key', { actionKey: '', seats: [0] }],
    ['a negative seat', { actionKey: 'choose', seats: [-1] }],
    ['a fractional seat', { actionKey: 'choose', seats: [0.5] }],
    ['an extra key', { actionKey: 'choose', seats: [0], extra: true }],
  ])('discards a stored seat draft with %s', (_case, value) => {
    const action = pickSeats('choose', '选择玩家', 2);
    const first = renderStepInteraction(action);
    act(() => {
      first.result.current.onSeatTap(0);
    });
    first.unmount();
    const key = Object.keys(localStorage).find((k) =>
      k.includes('@room:draft:step-action-selection:'),
    );
    if (key === undefined) throw new Error('Expected the stored seat draft');
    const { version, scopeKey } = z
      .object({ version: z.number(), scopeKey: z.string() })
      .parse(JSON.parse(localStorage.getItem(key) ?? 'null'));
    localStorage.setItem(key, JSON.stringify({ version, scopeKey, value }));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const second = renderStepInteraction(action);

    expect(second.result.current.seatSelection?.selected).toEqual([]);
    expect(localStorage.getItem(key)).toBeNull();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith(
      '[ScopedDraft] Stored scoped draft discarded',
      expect.objectContaining({
        namespace: 'step-action-selection',
        reason: 'stored_entry_discarded',
        kind: 'invalid_schema',
      }),
    );
    errorSpy.mockRestore();
  });

  it('shows a private result as a notice and acknowledges it', async () => {
    const { result, submit } = renderStepInteraction([], {
      presentation: {
        ...EMPTY_PRESENTATION,
        pendingResult: { title: '结果', text: '你看到了结果' },
      },
    });
    const notice = interactionOf(result, 'notice');
    expect(notice).toMatchObject({
      title: '结果',
      text: '你看到了结果',
    });
    expect(keyLook(notice.acknowledgeKey)).toBe(KeyLook.idle);
    await act(() => pressKey(notice.acknowledgeKey));
    expect(submit).toHaveBeenCalledWith({
      stepId: 'first',
      serial: 1,
      actionKey: STEP_RESULT_ACK_ACTION_KEY,
    });
  });

  it('asks before showing view content and submits only after it is acknowledged', async () => {
    const { result, submit } = renderStepInteraction({
      kind: 'view',
      stance: 'commit',
      key: 'view',
      label: '查看结果',
      availability: { kind: 'available' },
      content: { title: '秘密结果', text: '内容' },
    });
    pressRoomAction(result.current.actions[0]);
    const question = interactionOf(result, 'confirm');
    expect(question).toMatchObject({ title: '查看结果？', confirmLabel: '查看' });
    act(() => void pressKey(question.confirmKey));
    const notice = interactionOf(result, 'notice');
    expect(notice).toMatchObject({ title: '秘密结果', text: '内容' });
    expect(submit).not.toHaveBeenCalled();

    await act(() => pressKey(notice.acknowledgeKey));
    expect(submit).toHaveBeenCalledWith({ stepId: 'first', serial: 1, actionKey: 'view' });
    expect(result.current.interaction).toBeNull();
  });

  it('opens the card picker and confirms the selected card inside it', async () => {
    const action: PresentedAction = {
      kind: 'pickCard',
      stance: 'commit',
      key: 'pick',
      label: '选择卡牌',
      availability: { kind: 'available' },
      cards: [
        { index: 4, label: '一张卡牌', unavailableReason: null },
        { index: 5, label: '预言家', portraitRoleId: 'seer', unavailableReason: null },
      ],
      hint: null,
    };
    const { result, submit } = renderStepInteraction(action);
    pressRoomAction(result.current.actions[0]);
    expect(result.current.cardPicker?.cards).toEqual([
      { ...action.cards[0], portrait: null },
      { ...action.cards[1], portrait: portraitOf('seer') },
    ]);
    expect(result.current.cardPicker?.confirm).toBeNull();
    act(() => result.current.cardPicker?.onSelect(4));
    expect(result.current.cardPicker?.selectedIndex).toBe(4);
    expect(result.current.interaction).toBeNull();
    await act(async () => result.current.cardPicker?.confirm?.submit.action());

    expect(submit).toHaveBeenCalledWith({
      stepId: 'first',
      serial: 1,
      actionKey: 'pick',
      cardIndex: 4,
    });
    expect(result.current.cardPicker).toBeNull();
  });

  it('closes the card picker when the active step changes', () => {
    const action: PresentedAction = {
      kind: 'pickCard',
      stance: 'commit',
      key: 'pick',
      label: '选择卡牌',
      availability: { kind: 'available' },
      cards: [{ index: 4, label: '一张卡牌', unavailableReason: null }],
      hint: null,
    };
    const { result, rerender } = renderStepInteraction(action);
    pressRoomAction(result.current.actions[0]);
    expect(result.current.cardPicker).not.toBeNull();

    rerender({
      currentPresentation: { ...NEXT_STEP, actions: [action] },
      flight: IDLE_KEY_GROUP_FLIGHT,
    });
    expect(result.current.cardPicker).toBeNull();
  });

  it('tracks a direct seat pick through command holds and stops once the actor is done', () => {
    const { result, presentation, rerender } = renderStepInteraction(
      pickSeats('choose', '选择', 1),
    );
    expect(result.current.readiness).toBe('ready');
    rerender({
      currentPresentation: presentation,
      flight: { inFlight: true, pendingKey: 'other-key' },
    });
    expect(result.current.readiness).toBe('busy');
    rerender({ currentPresentation: EMPTY_PRESENTATION, flight: IDLE_KEY_GROUP_FLIGHT });
    expect(result.current.readiness).toBeNull();
  });

  it('presents nothing while narration plays', () => {
    const { result } = renderStepInteraction(pickSeats('choose', '选择座位', 1), {
      presentation: { ...EMPTY_PRESENTATION, pendingResult: { title: '结果', text: '私密信息' } },
      narration: { isAudioPlaying: true, isResumeDue: false },
    });
    expect(result.current.interaction).toBeNull();
    expect(result.current.seatHint).toBeNull();
    expect(result.current.readiness).toBe('narration');
  });

  it.each([
    ['narration plays', { narration: { isAudioPlaying: true, isResumeDue: false } }],
    ['the host resume gate is due', { narration: { isAudioPlaying: false, isResumeDue: true } }],
    ['the viewer reads room information', { isReadingRoomInformation: true }],
  ] as const)('holds every step key with the narration reason while %s', (_case, options) => {
    const { result } = renderStepInteraction([VIEW, DIRECT], options);
    expect(result.current.actions.map((action) => action.press)).toEqual([
      { kind: 'blocked', reason: AUDIO_WAITING_LABEL },
      { kind: 'blocked', reason: AUDIO_WAITING_LABEL },
    ]);
  });

  it('opens the step keys once narration is idle and the resume gate answered', () => {
    const { result } = renderStepInteraction([VIEW], {
      narration: IDLE_NARRATION,
    });
    expect(result.current.actions[0]?.press.kind).toBe('open');
  });

  it('keeps a private result open after its acknowledgement is rejected', async () => {
    const { result, submit } = renderStepInteraction([], {
      presentation: { ...EMPTY_PRESENTATION, pendingResult: { title: '结果', text: '私密信息' } },
    });
    submit.mockResolvedValueOnce(false);
    await act(() => pressKey(interactionOf(result, 'notice').acknowledgeKey));
    const again = interactionOf(result, 'notice');
    expect(keyLook(again.acknowledgeKey)).toBe(KeyLook.idle);
    await act(() => pressKey(again.acknowledgeKey));
    expect(submit).toHaveBeenCalledTimes(2);
    expect(result.current.interaction).toBeNull();
  });

  it('keeps the question for a retry when its submission is undelivered', async () => {
    const { result, submit } = renderStepInteraction(DIRECT);
    submit.mockRejectedValueOnce(new Error('undelivered'));
    pressRoomAction(result.current.actions[0]);
    await act(() => pressKey(interactionOf(result, 'confirm').confirmKey));
    const retry = interactionOf(result, 'confirm');
    expect(keyLook(retry.confirmKey)).toBe(KeyLook.idle);
    await act(() => pressKey(retry.confirmKey));
    expect(submit).toHaveBeenCalledTimes(2);
    expect(result.current.interaction).toBeNull();
  });

  it('names the zone question’s key by the step action, so the room group draws it busy for its own command', () => {
    const { result } = renderStepInteraction(DIRECT);
    pressRoomAction(result.current.actions[0]);
    const { confirmKey } = interactionOf(result, 'confirm');
    expect(keyLook(confirmKey, { inFlight: true, pendingKey: 'confirm' })).toBe(KeyLook.busy);
    expect(keyLook(confirmKey, { inFlight: true, pendingKey: 'other-key' })).toBe(KeyLook.held);
  });

  it('keeps a step key pressable while another room command runs: it only opens its question', () => {
    const { result } = renderStepInteraction(DIRECT);
    expect(
      roomKeyState(result.current.actions[0], { inFlight: true, pendingKey: 'other-key' })?.kind,
    ).toBe('ready');
  });

  it.each([
    [{ kind: 'syncing' }, 'syncing'],
    [{ kind: 'connecting', attempt: 2 }, 'connecting'],
    [{ kind: 'waiting', cause: 'offline', attempt: 1, nextRetryAtMs: null }, 'offline'],
    [{ kind: 'waiting', cause: 'hidden', attempt: 1, nextRetryAtMs: null }, 'hidden'],
    [{ kind: 'waiting', cause: 'backoff', attempt: 1, nextRetryAtMs: 500 }, 'backoff'],
  ] as const)('blocks result acknowledgement during %o with its real reason', (status, reason) => {
    const { result } = renderStepInteraction([], {
      status,
      presentation: { ...EMPTY_PRESENTATION, pendingResult: { title: '结果', text: '私密信息' } },
    });
    expect(keyLook(interactionOf(result, 'notice').acknowledgeKey)).toBe('disabled');
    expect(result.current.readiness).toBe(reason);
  });

  it('arms a local view in the actual syncing zone, but waits for live before sending the ACK', async () => {
    vi.useFakeTimers();
    const submit = vi.fn().mockResolvedValue(true);
    function SyncZone({
      status,
      pending = 0,
      reading = false,
    }: {
      status: LinkStatus;
      pending?: number;
      reading?: boolean;
    }) {
      const commands = testKeyGroup();
      const connection = { status, pendingDurableCount: pending, onRetryNow: vi.fn() };
      const presentation = { ...EMPTY_PRESENTATION, actions: [VIEW] };
      const step = useStepInteraction({
        presentation,
        commands,
        connection,
        submit,
        draftIdentity: { userId: 'user', roomId: 'room' },
        describeConfirmation: () => ({ title: '确认', body: null, tone: 'default' }),
        narration: IDLE_NARRATION,
        isReadingRoomInformation: reading,
        resolvePortrait: portraitOf,
      });
      const tasks = useRoomTasks(
        {
          gameType: 'avalon',
          roomId: 'room',
          roomCode: '1234',
          revision: 1,
          viewer: { userId: 'user', seat: 0, isHost: false },
          commands,
          connection,
          controlledSeat: null,
          reading,
        },
        [stepOffer(1, presentation, 'avalon.step.submit')],
      );
      const { zone, pressKey } = useRoomActionZone(
        step.interaction
          ? { kind: 'interaction', interaction: step.interaction, lookups: [] }
          : { kind: 'absent' },
        commands,
        tasks,
      );
      if (!step.interaction)
        return (
          <button type="button" onClick={() => pressRoomAction(step.actions[0])}>
            打开
          </button>
        );
      return (
        <RoomActionZone
          zone={zone}
          tasks={tasks}
          seats={seatSource([seatViewModel(0)])}
          onKeyPress={pressKey}
          placement="dock"
        />
      );
    }
    try {
      const syncing = { kind: 'syncing' } as const;
      const { rerender } = render(<SyncZone status={syncing} />, { wrapper: keyGroupWrapper() });
      fireEvent.click(screen.getByText('打开'));
      const view = () => screen.getByRole('button', { name: '查看' });
      act(() => {
        vi.advanceTimersByTime(399);
      });
      fireEvent.click(view());
      expect(screen.queryByText('内容')).not.toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      fireEvent.click(view());
      expect(screen.getByText('内容')).toBeInTheDocument();
      const ack = () => screen.getByRole('button', { name: '知道了' });
      expect(ack()).toBeDisabled();
      fireEvent.click(ack());
      expect(submit).not.toHaveBeenCalled();
      rerender(<SyncZone status={{ kind: 'live' }} pending={1} />);
      expect(ack()).toBeDisabled();
      rerender(<SyncZone status={{ kind: 'live' }} />);
      fireEvent.click(ack());
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(submit).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('allows local reading but not action selection or acknowledgement during foreground sync', async () => {
    const { result, submit } = renderStepInteraction([DIRECT, VIEW], {
      status: { kind: 'syncing' },
    });
    expect(roomKeyState(result.current.actions[0])?.kind).toBe('blocked');
    pressRoomAction(result.current.actions[1]);
    await act(() => pressKey(interactionOf(result, 'confirm').confirmKey));
    expect(keyLook(interactionOf(result, 'notice').acknowledgeKey)).toBe('disabled');
    expect(submit).not.toHaveBeenCalled();
  });

  it('holds the step keys while a durable command is still pending', () => {
    const { result } = renderStepInteraction([], {
      presentation: { ...EMPTY_PRESENTATION, pendingResult: { title: '结果', text: '私密信息' } },
      hasPendingDurable: true,
    });
    expect(keyLook(interactionOf(result, 'notice').acknowledgeKey)).toBe('disabled');
    expect(result.current.readiness).toBe('pending');
  });

  it('drops an open question and reports it when the active step changes', () => {
    const { result, rerender } = renderStepInteraction(DIRECT);
    pressRoomAction(result.current.actions[0]);
    expect(result.current.interaction).not.toBeNull();

    rerender({
      currentPresentation: { ...NEXT_STEP, actions: [DIRECT] },
      flight: IDLE_KEY_GROUP_FLIGHT,
    });
    expect(result.current.interaction).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('当前行动步骤已变化，请重新选择');
  });

  it('does not report a stale question after its action was submitted', async () => {
    const { result, rerender, submit } = renderStepInteraction(DIRECT);
    pressRoomAction(result.current.actions[0]);
    await act(() => pressKey(interactionOf(result, 'confirm').confirmKey));

    rerender({
      currentPresentation: { ...NEXT_STEP, actions: [DIRECT] },
      flight: IDLE_KEY_GROUP_FLIGHT,
    });
    expect(submit).toHaveBeenCalledOnce();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe('useStepInteraction step portrait', () => {
  const SEER = portraitOf('seer');

  it('heads the actor’s step with the portrait of the role the engine shows it as', () => {
    const { result } = renderStepInteraction(DIRECT);
    expect(result.current.heading).toEqual({ title: '行动', portrait: SEER });
  });

  it('heads a non-actor’s step with its name and no portrait', () => {
    const { result } = renderStepInteraction([], {
      presentation: { ...EMPTY_PRESENTATION, isActor: false, portraitRoleId: null },
    });
    expect(result.current.heading).toEqual({ title: '行动', portrait: null });
  });

  it('has no heading between steps', () => {
    const hook = renderHook(() =>
      useStepInteraction({
        presentation: null,
        draftIdentity: { userId: 'user-1', roomId: 'room-1' },
        describeConfirmation: () => ({ title: '确认？', body: null, tone: 'default' }),
        submit: vi.fn().mockResolvedValue(true),
        narration: IDLE_NARRATION,
        commands: testKeyGroup(),
        connection: { status: { kind: 'live' }, pendingDurableCount: 0 },
        resolvePortrait: portraitOf,
      }),
    );
    expect(hook.result.current.heading).toBeNull();
  });

  it('carries the step portrait on the direct confirm', () => {
    const { result } = renderStepInteraction(DIRECT);
    pressRoomAction(result.current.actions[0]);
    expect(interactionOf(result, 'confirm').portrait).toEqual(SEER);
  });

  it('carries the step portrait on a seat pick’s confirm and on a variable pick', () => {
    const single = renderStepInteraction(pickSeats('choose', '选择座位', 1));
    act(() => {
      single.result.current.onSeatTap(2);
    });
    expect(interactionOf(single.result, 'confirm').portrait).toEqual(SEER);

    const many = renderStepInteraction(pickSeats('chooseMany', '选择玩家', 2));
    act(() => {
      many.result.current.onSeatTap(0);
    });
    expect(interactionOf(many.result, 'selecting').portrait).toEqual(SEER);
  });

  it('carries the step portrait on view content, marking it as no result', () => {
    const { result } = renderStepInteraction({
      kind: 'view',
      stance: 'commit',
      key: 'view',
      label: '查看结果',
      availability: { kind: 'available' },
      content: { title: '秘密结果', text: '内容' },
    });
    pressRoomAction(result.current.actions[0]);
    expect(interactionOf(result, 'confirm').portrait).toEqual(SEER);
    act(() => void pressKey(interactionOf(result, 'confirm').confirmKey));
    expect(interactionOf(result, 'notice')).toMatchObject({ portrait: SEER, isResult: false });
  });

  it('carries the step portrait on a submitted result, marking it as the result', () => {
    const { result } = renderStepInteraction([], {
      presentation: { ...EMPTY_PRESENTATION, pendingResult: { title: '结果', text: '5号是好人' } },
    });
    expect(interactionOf(result, 'notice')).toMatchObject({ portrait: SEER, isResult: true });
  });

  it('heads the card picker with the step portrait', () => {
    const { result } = renderStepInteraction({
      kind: 'pickCard',
      stance: 'commit',
      key: 'pick',
      label: '选择卡牌',
      availability: { kind: 'available' },
      cards: [{ index: 4, label: '一张卡牌', unavailableReason: null }],
      hint: null,
    });
    pressRoomAction(result.current.actions[0]);
    expect(result.current.cardPicker?.portrait).toEqual(SEER);
  });
});
