/**
 * The assistant bubble goes wherever the user puts it and stays there (user ruling 2026-12-02:
 * 「我的小助手，不需要被限制，永远不会被挤开。我想放哪里就哪里。」). The real overlay and the real
 * action zone render together; nothing but the safe area bounds the bubble.
 */
import {
  type AvalonView,
  projectAvalonStateForUser,
} from '@game-judge/game-engine/games/avalon/public';
import {
  GameStatus,
  type WerewolfPublicCommand,
  type WerewolfView,
} from '@game-judge/game-engine/games/werewolf/public';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { act, fireEvent, render, screen } from '@testing-library/react';

import { KeyGroupProvider } from '@/components/keyGroup';
import { AssistantOverlay } from '@/features/assistant/components/AssistantOverlay';
import { BUBBLE_MARGIN, BUBBLE_SIZE } from '@/features/assistant/model/bubbleLayout';
import type { GameAssistant } from '@/features/assistant/model/GameAssistant';
import { RoomActionZone } from '@/features/room/components/RoomActionZone';
import { useRoomLinkSnapshot } from '@/features/room/controllers/useRoomLinkSnapshot';
import { useRoomActionZone } from '@/features/room/hooks/useRoomActionZone';
import type { RoomActionZoneModel } from '@/features/room/model/RoomActionZone';
import { avalonAssistant } from '@/games/avalon/assistant/avalonAssistant';
import { werewolfAssistant } from '@/games/werewolf/assistant/werewolfAssistant';
import type { RoomLink } from '@/platform/realtime/types';
import { storage } from '@/platform/storage/localStorage';
import { openAssistant } from '@/services/assistant/assistantBridge';
import { readAssistantBubblePosition } from '@/services/assistant/assistantPositionStore';
import { playAvalonTestGame } from '@/test-utils/avalonState';
import { testKeyGroup } from '@/test-utils/keyGroup';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import { seatSource } from '@/test-utils/roomSeat';
import { buildWerewolfTestView } from '@/test-utils/werewolfState';

const USER = 'host-1';
const WIDTH = 390;
const HEIGHT = 844;

const ZONE: RoomActionZoneModel = {
  kind: 'choices',
  lookups: [],
  seatHint: null,
  sections: [
    {
      owner: 'player',
      title: '女巫行动',
      portrait: null,
      message: null,
      note: null,
      keys: [
        {
          id: 'player:use-antidote',
          label: '对3号用解药',
          role: 'primary',
          press: { kind: 'open', onPress: () => {} },
          opensDialog: false,
          confirmation: null,
          testID: undefined,
        },
      ],
    },
  ],
};

function Zone({ model }: { readonly model: RoomActionZoneModel }) {
  const group = testKeyGroup();
  const { zone, pressKey } = useRoomActionZone(model, group);
  return (
    <KeyGroupProvider group={group}>
      <RoomActionZone seats={seatSource([])} zone={zone} onKeyPress={pressKey} placement="dock" />
    </KeyGroupProvider>
  );
}

function werewolfSession(roomId: string) {
  return createFakeRoomLink<WerewolfView, WerewolfPublicCommand>(
    readyLinkSnapshot<WerewolfView>(testIdentity('werewolf', { userId: USER, roomId }), {
      gameType: 'werewolf',
      revision: 1,
      state: buildWerewolfTestView(
        {
          status: GameStatus.Ongoing,
          templateRoles: ['witch'],
          roster: { 0: { seat: 0, userId: USER, profile: { displayName: '我' } } },
          players: { 0: { seat: 0, role: 'witch' } },
        },
        USER,
      ),
    }),
  );
}

function avalonSession() {
  return createFakeRoomLink<AvalonView, object>(
    readyLinkSnapshot<AvalonView>(testIdentity('avalon', { userId: USER, roomId: 'room-avalon' }), {
      gameType: 'avalon',
      revision: 1,
      state: projectAvalonStateForUser(playAvalonTestGame(0), USER),
    }),
  );
}

function Room<TState extends BaseGameState<string>>({
  gameType,
  session,
  assistant,
  zone,
}: {
  readonly gameType: GameType;
  readonly session: RoomLink<TState, object>;
  readonly assistant: GameAssistant<TState, unknown>;
  readonly zone: boolean;
}) {
  return (
    <>
      <AssistantOverlay
        gameType={gameType}
        session={session}
        room={useRoomLinkSnapshot(session)}
        assistant={assistant}
      />
      <Zone model={zone ? ZONE : { kind: 'absent' }} />
    </>
  );
}

function renderWerewolf(zone: boolean, roomId = 'room-1') {
  return render(
    <Room
      gameType="werewolf"
      session={werewolfSession(roomId)}
      assistant={werewolfAssistant}
      zone={zone}
    />,
  );
}

/** `hidden`: while the window is open the page behind it, the bubble included, is inert. */
function bubble(): HTMLElement {
  return screen.getByRole('button', { name: '小助手', hidden: true });
}

/** The rendered spot: the anchor's custom properties the stylesheet places it by. */
function placed(): { x: number; y: number } {
  const anchor = bubble().parentElement;
  if (anchor === null) throw new Error('Expected the bubble anchor');
  return {
    x: Number.parseFloat(anchor.style.getPropertyValue('--assistant-bubble-x')),
    y: Number.parseFloat(anchor.style.getPropertyValue('--assistant-bubble-y')),
  };
}

function drag(from: { x: number; y: number }, to: { x: number; y: number }) {
  fireEvent.pointerDown(bubble(), { pointerId: 1, button: 0, clientX: from.x, clientY: from.y });
  fireEvent.pointerMove(bubble(), { pointerId: 1, clientX: to.x, clientY: to.y });
  fireEvent.pointerUp(bubble(), { pointerId: 1, clientX: to.x, clientY: to.y });
}

function resizeWindow(width: number, height: number) {
  act(() => {
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', height);
    window.dispatchEvent(new Event('resize'));
  });
}

const DEFAULT_SPOT = {
  x: WIDTH - BUBBLE_SIZE - BUBBLE_MARGIN,
  y: HEIGHT - BUBBLE_SIZE - BUBBLE_MARGIN,
};

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('innerWidth', WIDTH);
  vi.stubGlobal('innerHeight', HEIGHT);
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture');
  for (const side of ['top', 'right', 'bottom', 'left']) {
    document.documentElement.style.setProperty(`--assistant-safe-${side}`, '0px');
  }
  vi.unstubAllGlobals();
});

it('keeps the bubble after leaving a seat without carrying the private draft into public chat', async () => {
  const session = werewolfSession('room-1');
  render(<Room gameType="werewolf" session={session} assistant={werewolfAssistant} zone={false} />);
  fireEvent.click(bubble());
  fireEvent.change(await screen.findByLabelText('输入消息'), { target: { value: '我的私密草稿' } });
  act(() =>
    session.publishRoom({
      gameType: 'werewolf',
      revision: 2,
      state: buildWerewolfTestView(
        {
          status: GameStatus.Unseated,
          templateRoles: ['witch'],
          roster: {},
          players: {},
        },
        USER,
      ),
    }),
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(bubble());
  expect(await screen.findByText('本局角色技能介绍？')).toBeVisible();
  expect(screen.getByLabelText('输入消息')).toHaveValue('');
});

it('refreshes an open assistant when nomination becomes voting without clearing the draft', async () => {
  const session = avalonSession();
  render(<Room gameType="avalon" session={session} assistant={avalonAssistant} zone={false} />);
  fireEvent.click(bubble());
  expect(await screen.findByText('队长该怎么组队？')).toBeVisible();
  fireEvent.change(screen.getByLabelText('输入消息'), { target: { value: '这队怎么看' } });
  act(() =>
    session.publishRoom({
      gameType: 'avalon',
      revision: 2,
      state: projectAvalonStateForUser(playAvalonTestGame(0, 0, 'vote'), USER),
    }),
  );
  expect(await screen.findByText('该投赞成还是反对？')).toBeVisible();
  expect(screen.queryByText('队长该怎么组队？')).toBeNull();
  expect(screen.queryByText('提案投票中')).toBeNull();
  expect(screen.getByLabelText('输入消息')).toHaveValue('这队怎么看');
});

describe('assistant bubble position', () => {
  it('can hide, reopen from the room menu and restore the seal without dragging', async () => {
    const first = renderWerewolf(false);
    fireEvent.keyDown(bubble(), { key: 'ArrowDown' });
    expect(placed().y).toBeGreaterThan(DEFAULT_SPOT.y);
    fireEvent.click(bubble());
    fireEvent.click(await screen.findByRole('button', { name: '悬浮按钮设置' }));
    fireEvent.click(await screen.findByRole('button', { name: '隐藏' }));
    first.unmount();
    renderWerewolf(false, 'room-2');
    expect(screen.queryByRole('button', { name: '小助手' })).toBeNull();
    act(() => openAssistant('werewolf'));
    fireEvent.click(await screen.findByRole('button', { name: '悬浮按钮设置' }));
    fireEvent.click(await screen.findByRole('button', { name: '移到左侧' }));
    expect(placed().x).toBe(BUBBLE_MARGIN);
    fireEvent.click(screen.getByRole('button', { name: '复位' }));
    expect(placed()).toEqual(DEFAULT_SPOT);
    expect(readAssistantBubblePosition(USER).position).toBeNull();
  });

  it('1. stays put when the action zone appears under it', () => {
    const view = renderWerewolf(false);
    expect(placed()).toEqual(DEFAULT_SPOT);

    view.rerender(
      <Room
        gameType="werewolf"
        session={werewolfSession('room-1')}
        assistant={werewolfAssistant}
        zone
      />,
    );
    expect(screen.getByRole('button', { name: '对3号用解药' })).toBeInTheDocument();
    expect(placed()).toEqual(DEFAULT_SPOT);
  });

  it('2. stays put when the action zone leaves', () => {
    const session = werewolfSession('room-1');
    const view = render(
      <Room gameType="werewolf" session={session} assistant={werewolfAssistant} zone />,
    );
    view.rerender(
      <Room gameType="werewolf" session={session} assistant={werewolfAssistant} zone={false} />,
    );
    expect(placed()).toEqual(DEFAULT_SPOT);
  });

  it('3. stops where it is released, even over the zone, and the zone never moves it', () => {
    const session = werewolfSession('room-1');
    const view = render(
      <Room gameType="werewolf" session={session} assistant={werewolfAssistant} zone />,
    );
    const target = { x: 150, y: 760 };
    drag(
      { x: DEFAULT_SPOT.x + 10, y: DEFAULT_SPOT.y + 10 },
      { x: target.x + 10, y: target.y + 10 },
    );

    expect(placed()).toEqual(target);
    expect(readAssistantBubblePosition(USER).position).toEqual(target);

    view.rerender(
      <Room gameType="werewolf" session={session} assistant={werewolfAssistant} zone={false} />,
    );
    expect(placed()).toEqual(target);
    view.rerender(
      <Room gameType="werewolf" session={session} assistant={werewolfAssistant} zone />,
    );
    expect(placed()).toEqual(target);
  });

  it('4. the keyboard never moves the bubble; the window pads for it', async () => {
    const visualViewport = Object.assign(new EventTarget(), { height: HEIGHT, offsetTop: 0 });
    vi.stubGlobal('visualViewport', visualViewport);
    renderWerewolf(false);
    fireEvent.click(bubble());
    await screen.findByRole('dialog', { name: '狼人杀助手' });
    expect(await screen.findByText('本局角色技能介绍？')).toBeVisible();
    expect(screen.queryByText('夜晚')).toBeNull();
    // A soft keyboard opens only for a focused text field.
    act(() => screen.getByLabelText('输入消息').focus());

    // The keyboard covers the visual viewport; the window pads by its height.
    act(() => {
      visualViewport.height = 500;
      visualViewport.dispatchEvent(new Event('resize'));
    });
    const positioner = document.querySelector<HTMLElement>('.assistant-positioner');
    if (positioner === null) throw new Error('Expected the open assistant window');
    expect(positioner.style.getPropertyValue('--assistant-keyboard-height')).toBe('344px');
    expect(placed()).toEqual(DEFAULT_SPOT);

    // A web-view that shrinks the layout viewport for the keyboard does not shrink the screen.
    resizeWindow(WIDTH, 500);
    expect(placed()).toEqual(DEFAULT_SPOT);

    // Without a focused text field the same change is a shorter screen: the bubble stays on it.
    act(() => screen.getByLabelText('输入消息').blur());
    resizeWindow(WIDTH, 499);
    expect(placed().y).toBeLessThan(499);
  });

  it('5. keeps one spot per user across rooms and games', () => {
    const first = renderWerewolf(false, 'room-1');
    drag({ x: DEFAULT_SPOT.x + 10, y: DEFAULT_SPOT.y + 10 }, { x: 40, y: 300 });
    const spot = placed();
    first.unmount();

    const second = renderWerewolf(false, 'room-2');
    expect(placed()).toEqual(spot);
    second.unmount();

    render(
      <Room gameType="avalon" session={avalonSession()} assistant={avalonAssistant} zone={false} />,
    );
    expect(placed()).toEqual(spot);
  });

  it('6. sits flush with the safe area and never leaves it', () => {
    document.documentElement.style.setProperty('--assistant-safe-top', '47px');
    document.documentElement.style.setProperty('--assistant-safe-bottom', '34px');
    renderWerewolf(false);
    const start = placed();

    drag({ x: start.x + 10, y: start.y + 10 }, { x: start.x + 10, y: -200 });
    expect(placed()).toEqual({ x: start.x, y: 47 });

    const top = placed();
    drag({ x: top.x + 10, y: top.y + 10 }, { x: 2000, y: 2000 });
    expect(placed()).toEqual({ x: WIDTH - BUBBLE_SIZE, y: HEIGHT - 34 - BUBBLE_SIZE });
  });

  it('6b. in landscape the side insets (notch, rounded corners) bound it left and right', () => {
    document.documentElement.style.setProperty('--assistant-safe-left', '44px');
    document.documentElement.style.setProperty('--assistant-safe-right', '48px');
    renderWerewolf(false);
    const start = placed();
    expect(start).toEqual({
      x: WIDTH - 48 - BUBBLE_SIZE - BUBBLE_MARGIN,
      y: DEFAULT_SPOT.y,
    });

    drag({ x: start.x + 10, y: start.y + 10 }, { x: -200, y: start.y + 10 });
    expect(placed()).toEqual({ x: 44, y: start.y });

    const left = placed();
    drag({ x: left.x + 10, y: left.y + 10 }, { x: 2000, y: left.y + 10 });
    expect(placed()).toEqual({ x: WIDTH - 48 - BUBBLE_SIZE, y: start.y });
  });

  it('7. a rotation re-clamps the drawn spot without saving; rotating back restores it', () => {
    renderWerewolf(false);
    const saved = { x: 300, y: 700 };
    drag({ x: DEFAULT_SPOT.x + 10, y: DEFAULT_SPOT.y + 10 }, { x: saved.x + 10, y: saved.y + 10 });
    expect(placed()).toEqual(saved);

    resizeWindow(HEIGHT, WIDTH);
    expect(placed()).toEqual({ x: 300, y: WIDTH - BUBBLE_SIZE });
    expect(readAssistantBubblePosition(USER).position).toEqual(saved);

    resizeWindow(WIDTH, HEIGHT);
    expect(placed()).toEqual(saved);
  });

  it('8. a cancelled gesture saves nothing; a lost capture ends the drag', () => {
    renderWerewolf(false);
    fireEvent.pointerDown(bubble(), {
      pointerId: 1,
      button: 0,
      clientX: DEFAULT_SPOT.x + 10,
      clientY: DEFAULT_SPOT.y + 10,
    });
    fireEvent.pointerMove(bubble(), { pointerId: 1, clientX: 100, clientY: 400 });
    expect(bubble()).toHaveAttribute('data-dragging', 'true');
    fireEvent.pointerCancel(bubble(), { pointerId: 1 });

    expect(bubble()).toHaveAttribute('data-dragging', 'false');
    expect(readAssistantBubblePosition(USER).position).toBeNull();

    fireEvent.pointerDown(bubble(), { pointerId: 2, button: 0, clientX: 100, clientY: 400 });
    fireEvent.pointerMove(bubble(), { pointerId: 2, clientX: 200, clientY: 500 });
    expect(bubble()).toHaveAttribute('data-dragging', 'true');
    fireEvent.lostPointerCapture(bubble(), { pointerId: 2 });
    expect(bubble()).toHaveAttribute('data-dragging', 'false');
    expect(readAssistantBubblePosition(USER).position).toBeNull();
  });

  // The saved spot is read in a useState initializer (render), so the read only reads; a corrupt
  // entry is logged and removed in an Effect after mounting and the default corner shows.
  it('9. a corrupt saved spot shows the default corner and is discarded after mounting', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    storage.set(`@assistant:bubble-position:${USER}`, '{"version":1,"x":');

    renderWerewolf(false);

    expect(placed()).toEqual(DEFAULT_SPOT);
    expect(storage.getString(`@assistant:bubble-position:${USER}`)).toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith(
      '[Assistant] Stored assistant bubble position discarded',
      expect.objectContaining({ reason: 'stored_entry_discarded', kind: 'invalid_json' }),
    );
    errorSpy.mockRestore();
  });
});
