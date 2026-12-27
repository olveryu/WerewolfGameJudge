import {
  type DrawGuessCommand,
  type DrawGuessStroke,
  type DrawGuessView,
  projectDrawGuessStateForUser,
} from '@game-judge/game-engine/games/drawguess/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

import { AlertHost } from '@/components/AlertHost';
import { KeyGroupProvider } from '@/components/keyGroup';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import type { DispatchOutcome } from '@/platform/realtime/types';
import { playDrawGuessDrawing } from '@/test-utils/drawguessState';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import { successfulRoomCommand, undeliveredRoomCommand } from '@/test-utils/roomCommand';
import { showErrorToast } from '@/utils/alertPresets';

import { drawGuessReview } from '../../review/drawGuessReview';
import { DrawGuessRoomScreen } from '../DrawGuessRoomScreen';

vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'host-1', displayName: '阿杰', isAnonymous: true } }),
}));
vi.mock('@/features/gacha/queries/useGachaQuery', () => ({
  useGachaStatusQuery: () => ({ data: undefined }),
}));
vi.mock('@/features/drawing/components/DrawingReactionEffects', () => ({
  DrawingReactionEffects: () => null,
}));
vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showErrorToast: vi.fn(),
}));
vi.mock('@/features/room/components/RoomEntryBoundary', () => ({
  RoomEntryBoundary: ({
    children,
  }: {
    children: (entry: { connection: RoomShellModel['connection'] }) => ReactNode;
  }) =>
    children({
      connection: { status: { kind: 'live' }, pendingDurableCount: 0, onRetryNow: vi.fn() },
    }),
}));
vi.mock('@/features/room/components/RoomShell', () => ({
  RoomShell: ({ model, content }: { model: RoomShellModel; content: { element: ReactNode } }) => (
    <KeyGroupProvider group={model.commands}>
      {model.capabilities.canTakeOverBots.isAllowed &&
        [2, 3].map((seat) => (
          <button
            key={seat}
            type="button"
            onClick={() => {
              const bots = model.capabilities.canTakeOverBots;
              if (bots.isAllowed) bots.execute(seat);
            }}
          >
            接管 {seat + 1}
          </button>
        ))}
      {content.element}
    </KeyGroupProvider>
  ),
}));

function drawing(ids: string[]): DrawGuessView {
  const state = playDrawGuessDrawing();
  if (state.phase.kind !== 'drawing') throw new Error('Expected drawing');
  const strokes = ids.map((id, index): DrawGuessStroke => ({
    id,
    authorSeat: 0,
    kind: 'brush',
    width: 5,
    color: '#000000',
    points: [{ x: 0.2, y: 0.3 + index * 0.1 }],
  }));
  return projectDrawGuessStateForUser(
    { ...state, roomCode: '1234', phase: { ...state.phase, strokes } },
    state.hostUserId,
  );
}

function renderDrawing() {
  const view = drawing(['A', 'B']);
  const identity = testIdentity('drawguess', { hostUserId: view.hostUserId });
  const link = createFakeRoomLink<DrawGuessView, DrawGuessCommand>(
    readyLinkSnapshot(identity, createRoomSnapshot(view, 1)),
  );
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <DrawGuessRoomScreen
          room={identity.room}
          entryReason={null}
          onOpenMusicSettings={vi.fn()}
          onOpenRoomSettings={vi.fn()}
          onOpenUserSettings={vi.fn()}
          session={link}
          review={drawGuessReview}
        />
        <AlertHost />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  function holdNext() {
    let finish!: (result: DispatchOutcome<DrawGuessView>) => void;
    const receipt = new Promise<DispatchOutcome<DrawGuessView>>((resolve) => {
      finish = resolve;
    });
    link.dispatch.mockReturnValueOnce(receipt);
    return finish;
  }
  function commit(ids: string[], revision: number) {
    const next = drawing(ids);
    link.publishRoom(createRoomSnapshot(next, revision));
    return successfulRoomCommand(next, `edit-${revision}`, revision);
  }
  return { user, link, holdNext, commit };
}

function button(name: string | RegExp) {
  return screen.getByRole('button', { name });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1000, toFake: ['Date', 'setInterval', 'clearInterval'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('isolates guesses across direct switches and applies a late receipt only to its author', async () => {
  const { user, holdNext, commit } = renderDrawing();
  const input = () => screen.getByRole('textbox', { name: '猜词输入框' });
  await user.click(button('接管 3'));
  await user.type(input(), '第一份');
  await user.click(button('接管 4'));
  expect(input()).toHaveValue('');
  await user.type(input(), '第二份');
  const finish = holdNext();
  await user.click(button('发送猜词'));
  await user.click(button('接管 3'));
  expect(input()).toHaveValue('第一份');
  await act(async () => finish(commit(['A', 'B'], 2)));
  expect(input()).toHaveValue('第一份');
  await user.click(button('接管 4'));
  expect(input()).toHaveValue('');
});

it('holds undo and clear until the receipt, but lets the drawer change tools and draw after the tap', async () => {
  const { user, link, holdNext, commit } = renderDrawing();
  const finishUndo = holdNext();
  await user.click(button('撤销'));
  await advance(650);
  expect(button('撤销')).toBeDisabled();
  await user.click(button('撤销'));
  expect(button(/选择颜色/)).toBeEnabled();
  expect(button(/选择粗细/)).toBeEnabled();
  await user.click(button('选择工具，当前画笔'));
  expect(button('清空画布')).toBeDisabled();
  await user.click(button('矩形'));
  await advance(300);
  expect(button('选择工具，当前矩形')).toBeEnabled();

  const canvas = screen.getByRole('img', { name: '绘画画布' });
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 150));
  Object.defineProperty(canvas, 'setPointerCapture', { value: vi.fn() });
  fireEvent.pointerDown(canvas, { pointerId: 1, pointerType: 'pen', clientX: 10, clientY: 10 });
  fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 50, clientY: 50 });
  fireEvent.pointerUp(canvas, { pointerId: 1 });
  await advance(300);
  expect(button('撤销')).toBeDisabled();
  expect(link.dispatch).toHaveBeenCalledOnce();
  await act(async () => finishUndo(commit(['A'], 2)));
  expect(button('撤销')).toBeEnabled();
  expect(button('重做')).toBeDisabled();
  link.dispatch.mockResolvedValueOnce(undeliveredRoomCommand());
  await advance(300);
  expect(link.dispatch.mock.calls.map(([command]) => command)).toMatchObject([
    { type: 'drawguess.stroke.undo' },
    { type: 'drawguess.stroke.add', stroke: { kind: 'rectangle' } },
  ]);
});

it('holds an existing redo during confirmed clear, restores it on failure and retires it on success', async () => {
  const { user, link, holdNext, commit } = renderDrawing();
  link.dispatch.mockImplementationOnce(async () => commit(['A'], 2));
  await user.click(button('撤销'));
  expect(button('重做')).toBeEnabled();
  const confirmClear = async () => {
    await user.click(button(/选择工具/));
    await user.click(button('清空画布'));
    await advance(650);
    const dialog = screen.getByRole('alertdialog', { name: '清空画布？' });
    await user.click(within(dialog).getByRole('button', { name: '清空' }));
    await advance(650);
  };
  const failClear = holdNext();
  await confirmClear();
  expect(button('撤销')).toBeDisabled();
  expect(button('重做')).toBeDisabled();
  await user.click(button(/选择工具/));
  expect(button('清空画布')).toBeDisabled();
  await user.click(button('关闭选择面板'));
  await advance(300);
  await act(async () => failClear(undeliveredRoomCommand()));
  expect(showErrorToast).toHaveBeenCalledWith('清空失败', expect.any(String));
  expect(button('撤销')).toBeEnabled();
  expect(button('重做')).toBeEnabled();
  link.dispatch.mockImplementationOnce(async () => commit([], 3));
  await confirmClear();
  expect(button('撤销')).toBeDisabled();
  expect(button('重做')).toBeDisabled();
  expect(link.dispatch.mock.calls.map(([command]) => command.type)).toEqual([
    'drawguess.stroke.undo',
    'drawguess.stroke.clear',
    'drawguess.stroke.clear',
  ]);
});
