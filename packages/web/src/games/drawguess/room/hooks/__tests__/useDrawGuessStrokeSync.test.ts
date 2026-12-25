import {
  type DrawGuessCommand,
  drawGuessEngine,
  type DrawGuessStroke,
  type DrawGuessView,
  projectDrawGuessStateForUser,
} from '@game-judge/game-engine/games/drawguess/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { act, renderHook } from '@testing-library/react';

import type { DrawingElement } from '@/features/drawing/model/drawing';
import { createFillRectangles } from '@/features/drawing/services/floodFill';
import * as drawingRenderer from '@/games/drawguess/services/renderDrawGuessDrawing';
import type { DispatchOutcome } from '@/platform/realtime/types';
import { buildDrawGuessTestState, playDrawGuessDrawing } from '@/test-utils/drawguessState';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import {
  rejectedRoomCommand,
  successfulRoomCommand,
  undeliveredRoomCommand,
} from '@/test-utils/roomCommand';
import { showErrorToast, showNoticeToast } from '@/utils/alertPresets';
import { handleError } from '@/utils/errorPipeline';

import { useDrawGuessStrokeSync } from '../useDrawGuessStrokeSync';

vi.mock('@/utils/alertPresets', () => ({ showErrorToast: vi.fn(), showNoticeToast: vi.fn() }));
vi.mock('@/utils/errorPipeline', () => ({ handleError: vi.fn() }));

const STROKE_FLUSH_MS = 300;
const lobby = buildDrawGuessTestState();
const STATE = projectDrawGuessStateForUser(lobby, lobby.hostUserId);

function brush(id: string): DrawingElement {
  return { id, kind: 'brush', color: '#000000', width: 5, points: [{ x: 1, y: 2 }] };
}

function authoritativeStroke(id: string): DrawGuessStroke {
  return {
    id,
    kind: 'brush',
    color: '#000000',
    width: 5,
    points: [{ x: 1, y: 2 }],
    authorSeat: 0,
  };
}

type Dispatch = (command: DrawGuessCommand) => Promise<DispatchOutcome<DrawGuessView>>;

function renderSync(
  dispatch: Dispatch,
  authoritativeStrokes: readonly DrawGuessStroke[] = [],
  phaseRevision = 1,
) {
  const link = createFakeRoomLink<DrawGuessView, DrawGuessCommand>(
    readyLinkSnapshot(testIdentity('drawguess'), createRoomSnapshot(STATE, 1)),
    dispatch,
  );
  const hook = renderHook(
    (props: { turnIndex: number; authoritativeStrokes: readonly DrawGuessStroke[] }) =>
      useDrawGuessStrokeSync({
        session: link,
        ...props,
        phaseRevision,
        effectiveSeat: 0,
        controlledSeat: null,
        canDraw: true,
      }),
    { initialProps: { turnIndex: 0, authoritativeStrokes } },
  );
  return { link, hook };
}

async function tick(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(STROKE_FLUSH_MS);
  });
}

describe('useDrawGuessStrokeSync', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(showErrorToast).mockClear();
    vi.mocked(showNoticeToast).mockClear();
    vi.mocked(handleError).mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each([true, false])(
    'fills the displayed region while a rectangle undo is pending (committed: %s)',
    async (committed) => {
      const rectangle: DrawGuessStroke = {
        id: 'border',
        kind: 'rectangle',
        color: '#000000',
        width: 5,
        start: { x: 0.2, y: 0.2 },
        end: { x: 0.8, y: 0.8 },
        authorSeat: 0,
      };
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      const { hook, link } = renderSync(
        async (command) => {
          if (command.type === 'drawguess.stroke.undo') {
            await pending;
            if (!committed) return rejectedRoomCommand('invalid_stroke');
          }
          return successfulRoomCommand(STATE);
        },
        [rectangle],
      );
      // Rasterize just the closed border in a 5x5 test surface; keep the production flood fill.
      const fill = vi
        .spyOn(drawingRenderer, 'createDrawGuessFillElement')
        .mockImplementation((elements, _point, color) => {
          const pixels = new Uint8Array(100).fill(255);
          if (elements.some((element) => element.id === 'border')) {
            for (const pixel of [6, 7, 8, 11, 13, 16, 17, 18]) pixels[pixel * 4] = 0;
          }
          return {
            id: 'paint',
            kind: 'fill',
            color,
            width: 5,
            rectangles: createFillRectangles(pixels, 5, 5, 12, [255, 255, 255, 255]),
          };
        });
      await act(async () => hook.result.current.undo());
      expect(hook.result.current.elements).toEqual([]);
      act(() => hook.result.current.onFill({ x: 0.5, y: 0.5 }, '#ff0000'));
      expect(fill.mock.calls[0]?.[0]).toEqual([]);
      expect(hook.result.current.elements).toMatchObject([
        { kind: 'fill', rectangles: [{ x: 0, y: 0, width: 5, height: 5 }] },
      ]);
      await tick();
      expect(link.dispatch).toHaveBeenCalledOnce();
      await act(async () => release());
      if (committed) hook.rerender({ turnIndex: 0, authoritativeStrokes: [] });
      expect(hook.result.current.elements.map((item) => item.id)).toEqual(
        committed ? ['paint'] : ['border', 'paint'],
      );
      await tick();
      expect(link.dispatch.mock.calls.map(([command]) => command.type)).toEqual([
        'drawguess.stroke.undo',
        'drawguess.stroke.add',
      ]);
      if (!committed) {
        act(() => hook.result.current.onFill({ x: 0.5, y: 0.5 }, '#ff0000'));
        expect(hook.result.current.elements.at(-1)).toMatchObject({
          rectangles: [{ x: 2, y: 2, width: 1, height: 1 }],
        });
      }
    },
  );

  it('uses immediate pending strokes once when filling before the next render', () => {
    const { hook } = renderSync(
      async () => successfulRoomCommand(STATE),
      [authoritativeStroke('A')],
    );
    const fill = vi.spyOn(drawingRenderer, 'createDrawGuessFillElement').mockReturnValue(null);
    act(() => {
      hook.result.current.onElementComplete(brush('A'));
      hook.result.current.onElementComplete(brush('B'));
      hook.result.current.onFill({ x: 0.5, y: 0.5 }, '#ff0000');
    });
    expect(fill.mock.calls[0]?.[0].map((item) => item.id)).toEqual(['A', 'B']);
  });

  it('keeps an undelivered stroke queued and resends it on the next flush', async () => {
    const outcomes = [undeliveredRoomCommand<DrawGuessView>(), successfulRoomCommand(STATE)];
    const { link, hook } = renderSync(async () => {
      const next = outcomes.shift();
      if (next === undefined) throw new Error('unexpected dispatch');
      return next;
    });

    act(() => hook.result.current.onElementComplete(brush('s1')));
    await tick();
    expect(hook.result.current.pendingCount).toBe(1);

    await tick();
    expect(link.dispatch).toHaveBeenCalledTimes(2);
    expect(hook.result.current.pendingCount).toBe(0);
  });

  it('drops a stroke the server rejected without retrying it', async () => {
    const { link, hook } = renderSync(async () => rejectedRoomCommand('invalid_stroke'));

    act(() => hook.result.current.onElementComplete(brush('s1')));
    await tick();
    await tick();

    expect(link.dispatch).toHaveBeenCalledTimes(1);
    expect(hook.result.current.pendingCount).toBe(0);
  });

  it.each(['undo', 'clear'] as const)('waits for an in-flight add before %s', async (operation) => {
    let finish!: () => void;
    const sent = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const commands: string[] = [];
    const { hook } = renderSync(async (command) => {
      commands.push(command.type);
      if (command.type === 'drawguess.stroke.add') await sent;
      return successfulRoomCommand(STATE);
    });
    act(() => hook.result.current.onElementComplete(brush('s1')));
    await tick();
    await act(async () => {
      hook.result.current[operation]();
    });
    expect(commands).toEqual(['drawguess.stroke.add']);
    await act(async () => {
      finish();
      await sent;
    });
    expect(commands).toEqual(['drawguess.stroke.add', `drawguess.stroke.${operation}`]);
  });

  it.each(['undo', 'clear'] as const)(
    'orders A, B, %s and later C even when the timer owns A',
    async (operation) => {
      let release!: () => void;
      const sent = new Promise<void>((resolve) => {
        release = resolve;
      });
      const commands: string[] = [];
      const { hook } = renderSync(async (command) => {
        commands.push(command.type === 'drawguess.stroke.add' ? command.stroke.id : command.type);
        if (commands.length === 1) await sent;
        return successfulRoomCommand(STATE);
      });
      act(() => hook.result.current.onElementComplete(brush('A')));
      await tick();
      expect(hook.result.current.canUndo).toBe(true);
      act(() => {
        hook.result.current.onElementComplete(brush('B'));
        hook.result.current[operation]();
        hook.result.current.clear();
        hook.result.current.onElementComplete(brush('C'));
      });
      expect(hook.result.current.canUndo).toBe(false);
      await tick();
      expect(commands).toEqual(['A']);
      await act(async () => release());
      expect(commands).toEqual(['A', 'B', `drawguess.stroke.${operation}`]);
      expect(hook.result.current.canUndo).toBe(true);
      expect(hook.result.current.canRedo).toBe(false);
      await tick();
      expect(commands).toEqual(['A', 'B', `drawguess.stroke.${operation}`, 'C']);
    },
  );

  it('does not apply an edit to an older stroke when the last stroke was refused', async () => {
    const { hook, link } = renderSync(
      async () => rejectedRoomCommand('invalid_stroke'),
      [authoritativeStroke('A')],
    );
    await act(async () => {
      hook.result.current.onElementComplete(brush('B'));
      hook.result.current.undo();
    });
    await tick();
    expect(link.dispatch).toHaveBeenCalledOnce();
    expect(hook.result.current.elements.map((element) => element.id)).toEqual(['A']);
    expect(hook.result.current.canUndo).toBe(true);
    expect(hook.result.current.canRedo).toBe(false);
    expect(showNoticeToast).toHaveBeenCalledOnce();
  });

  it('does not undo A when B was not delivered; retries B before a fresh undo and redo', async () => {
    const commands: string[] = [];
    const { hook } = renderSync(async (command) => {
      commands.push(command.type === 'drawguess.stroke.add' ? command.stroke.id : command.type);
      return commands.length === 2 ? undeliveredRoomCommand() : successfulRoomCommand(STATE);
    });
    await act(async () => {
      hook.result.current.onElementComplete(brush('A'));
      hook.result.current.onElementComplete(brush('B'));
      hook.result.current.undo();
    });
    expect(commands).toEqual(['A', 'B']);
    expect(hook.result.current.pendingCount).toBe(1);
    expect(hook.result.current.canUndo).toBe(true);
    expect(showErrorToast).toHaveBeenCalledOnce();
    await act(async () => hook.result.current.undo());
    expect(hook.result.current.canRedo).toBe(true);
    act(() => hook.result.current.redo());
    await tick();
    expect(commands).toEqual(['A', 'B', 'B', 'drawguess.stroke.undo', 'B']);
  });

  it('retires the old edit and pending strokes before another turn can send', async () => {
    let finish!: () => void;
    const request = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { link, hook } = renderSync(async () => {
      await request;
      return successfulRoomCommand(STATE);
    });
    const previous = hook.result.current;
    act(() => previous.onElementComplete(brush('A')));
    await tick();
    act(() => {
      previous.onElementComplete(brush('B'));
      previous.clear();
    });
    hook.rerender({ turnIndex: 1, authoritativeStrokes: [] });
    await act(async () => {
      previous.clear();
      finish();
    });
    await tick();
    expect(link.dispatch).toHaveBeenCalledOnce();
    expect(hook.result.current.pendingCount).toBe(0);
    expect(hook.result.current.canRedo).toBe(false);
  });

  it('does not let a late undo unlock a different turn or populate its redo stack', async () => {
    let finishOld!: () => void;
    let finishCurrent!: () => void;
    const oldReceipt = new Promise<void>((resolve) => {
      finishOld = resolve;
    });
    const currentReceipt = new Promise<void>((resolve) => {
      finishCurrent = resolve;
    });
    const { link, hook } = renderSync(
      async (command) => {
        if (command.type !== 'drawguess.stroke.undo') throw new Error(command.type);
        await (command.turnIndex === 0 ? oldReceipt : currentReceipt);
        return successfulRoomCommand(STATE);
      },
      [authoritativeStroke('A'), authoritativeStroke('B')],
    );
    const previous = hook.result.current;
    await act(async () => previous.undo());
    expect(hook.result.current.canUndo).toBe(false);
    hook.rerender({
      turnIndex: 1,
      authoritativeStrokes: [authoritativeStroke('C'), authoritativeStroke('D')],
    });
    expect(hook.result.current.canUndo).toBe(true);
    await act(async () => {
      previous.clear();
      hook.result.current.undo();
    });
    await act(async () => finishOld());
    expect(hook.result.current.canUndo).toBe(false);
    expect(hook.result.current.canRedo).toBe(false);
    await act(async () => finishCurrent());
    expect(hook.result.current.canUndo).toBe(true);
    expect(hook.result.current.canRedo).toBe(true);
    act(() => hook.result.current.redo());
    expect(hook.result.current.canRedo).toBe(false);
    await tick();
    expect(link.dispatch.mock.calls.map(([command]) => command)).toMatchObject([
      { type: 'drawguess.stroke.undo', turnIndex: 0 },
      { type: 'drawguess.stroke.undo', turnIndex: 1 },
      { type: 'drawguess.stroke.add', turnIndex: 1, stroke: { id: 'D' } },
    ]);
  });

  it.each(['count', 'bytes'])(
    'shows the real engine %s limit once, drops whole denied strokes and allows drawing after undo',
    async (limit) => {
      const initial = playDrawGuessDrawing();
      if (initial.phase.kind !== 'drawing') throw new Error('Expected drawing');
      const longPoints = Array.from({ length: 14000 }, (_, index) => ({
        x: index / 14000,
        y: 1 - index / 14000,
      }));
      const element = (id: string): DrawingElement => ({
        ...brush(id),
        kind: 'brush',
        points: limit === 'bytes' ? longPoints : [{ x: 0.2, y: 0.3 }],
      });
      const strokes: DrawGuessStroke[] = Array.from(
        { length: limit === 'bytes' ? 1 : 300 },
        (_, index) => ({ ...element(`existing-${index}`), authorSeat: 0 }),
      );
      let state: typeof initial = { ...initial, phase: { ...initial.phase, strokes } };
      const { link, hook } = renderSync(
        async (command) => {
          const decision = drawGuessEngine.decide(state, command, {
            actor: { kind: 'user', userId: state.hostUserId },
            controlledSeat: null,
            nowMs: 10,
            commandId: 'test',
            randomSeed: 'test',
          });
          if (decision.kind === 'reject') return rejectedRoomCommand(decision.reason);
          state = decision.events.reduce(drawGuessEngine.evolve, state);
          return successfulRoomCommand(projectDrawGuessStateForUser(state, state.hostUserId));
        },
        strokes,
        initial.phaseRevision,
      );
      for (const id of ['over-1', 'over-2']) {
        act(() => hook.result.current.onElementComplete(element(id)));
        await tick();
      }
      await tick();
      expect(link.dispatch).toHaveBeenCalledTimes(2);
      expect(showNoticeToast).toHaveBeenCalledExactlyOnceWith('同步笔画失败', '本轮笔画已达上限');
      expect(hook.result.current.pendingCount).toBe(0);
      expect(state.phase).toMatchObject({ strokes });
      await act(async () => hook.result.current.undo());
      act(() => hook.result.current.onElementComplete(element('fits')));
      await tick();
      if (state.phase.kind !== 'drawing') throw new Error('Expected drawing');
      expect(state.phase.strokes.at(-1)?.id).toBe('fits');
      expect(state.phase.strokes).toHaveLength(strokes.length);
      act(() => hook.result.current.onElementComplete(element('over-again')));
      await tick();
      expect(showNoticeToast).toHaveBeenCalledTimes(2);
    },
  );

  it('drops and reports a stroke whose request threw instead of retrying it forever', async () => {
    const failure = new Error('HTTP 403');
    const { link, hook } = renderSync(async () => {
      throw failure;
    });

    act(() => hook.result.current.onElementComplete(brush('s1')));
    await tick();
    await tick();

    expect(link.dispatch).toHaveBeenCalledTimes(1);
    expect(hook.result.current.pendingCount).toBe(0);
    expect(handleError).toHaveBeenCalledWith(
      failure,
      expect.objectContaining({ label: '同步笔画' }),
    );
  });

  it('restores an optimistically undone stroke when the undo is not committed', async () => {
    const { hook } = renderSync(async () => undeliveredRoomCommand(), [authoritativeStroke('s1')]);

    await act(async () => {
      hook.result.current.undo();
      await vi.runOnlyPendingTimersAsync();
    });

    expect(hook.result.current.elements.map((element) => element.id)).toEqual(['s1']);
    expect(hook.result.current.canRedo).toBe(false);
    expect(showErrorToast).toHaveBeenCalledWith('撤销失败', expect.any(String));
  });

  it('keeps the canvas and notifies when the clear is turned down', async () => {
    const { hook } = renderSync(
      async () => rejectedRoomCommand('phase'),
      [authoritativeStroke('s1')],
    );

    await act(async () => {
      hook.result.current.clear();
      await vi.runOnlyPendingTimersAsync();
    });

    expect(hook.result.current.elements.map((element) => element.id)).toEqual(['s1']);
    expect(showNoticeToast).toHaveBeenCalledWith('清空失败', expect.any(String));
  });
});
