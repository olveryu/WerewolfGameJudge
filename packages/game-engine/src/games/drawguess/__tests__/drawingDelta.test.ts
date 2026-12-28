import { expect, it } from 'vitest';

import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import { createRoomCommandResult } from '../../../platform/protocol/commandResult';
import {
  createCommandDecidedFrame,
  createDeltaFrame,
  createRevisionReceipt,
  createStateUpdateFrame,
  createSyncCurrentFrame,
  createSyncFrame,
  createSyncSnapshotFrame,
  parseIncrementalFrame,
} from '../../../platform/realtime/protocol';
import type { DrawGuessCommand } from '../commands/types';
import { DRAWGUESS_REASONS } from '../domain/decision';
import { drawGuessEngine } from '../engine';
import { createDrawingDelta, decodeDrawingDelta } from '../state/drawingDelta';
import { DEFAULT_DRAWGUESS_CONFIG } from '../state/types';

const roomId = 'a'.repeat(64);
const encoder = new TextEncoder();
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength;

function brush(n: number) {
  return {
    id: `s${n}`,
    kind: 'brush' as const,
    color: '#ff0000',
    width: 5,
    authorSeat: 0,
    points: Array.from({ length: 40 }, (_, i) => ({
      x: ((i * 7 + n) % 1000) / 1000,
      y: ((i * 9 + 2 * n) % 1000) / 1000,
    })),
  };
}

function drawing() {
  const game = createEngineSession(drawGuessEngine, {
    config: { ...DEFAULT_DRAWGUESS_CONFIG, numberOfPlayers: 10 },
  });
  for (let seat = 0; seat < 10; seat++) {
    game.send(
      { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
      seat === 0 ? 'host' : `u${seat}`,
    );
  }
  game.send({ type: 'drawguess.game.begin' });
  game.sendAs(
    {
      type: 'drawguess.words.dealt',
      gameSequence: game.state.gameSequence,
      turnIndex: 0,
      choices: [
        { word: '大熊猫', pinyinInitials: 'd x m' },
        { word: '火锅', pinyinInitials: 'h g' },
        { word: '风筝', pinyinInitials: 'f z' },
      ],
    },
    game.systemContext('deal'),
  );
  game.send({
    type: 'drawguess.word.choose',
    turnIndex: 0,
    phaseRevision: game.state.phaseRevision,
    word: '大熊猫',
  });
  const window = { turnIndex: 0, phaseRevision: game.state.phaseRevision };
  const commit = (command: DrawGuessCommand, actor = 'host') => {
    const previous = game.state;
    const context = actor === 'system' ? game.systemContext('hint') : game.context(actor);
    const decision = game.decideAs(command, context);
    if (decision.kind !== 'commit') throw new Error(decision.reason);
    const state = game.sendAs(command, context);
    const delta = createDrawingDelta(previous, state, decision.events);
    if (!delta) throw new Error(`No drawing delta for ${command.type}`);
    return { previous, state, delta };
  };
  return { game, window, commit };
}

it('reconstructs all live event families, including undo, redraw, clear and private guess state', () => {
  const { game, window, commit } = drawing();
  let merged = game.state;
  function apply(command: DrawGuessCommand, actor?: string) {
    const { state, delta } = commit(command, actor);
    const wire = JSON.stringify(delta);
    if (command.type !== 'drawguess.stroke.add') expect(wire).not.toContain('points');
    const next = decodeDrawingDelta(JSON.parse(wire))(merged);
    expect(next).toEqual(state);
    if (!next) throw new Error('Unexpected baseline mismatch');
    merged = next;
  }
  const add = { type: 'drawguess.stroke.add' as const, ...window, stroke: brush(1) };
  apply(add);
  apply({ type: 'drawguess.stroke.undo', ...window });
  apply(add);
  const { points, ...base } = brush(2);
  apply({ ...add, stroke: { ...base, kind: 'line', start: points[0]!, end: points[1]! } });
  apply({
    ...add,
    stroke: {
      ...base,
      id: 'fill',
      kind: 'fill',
      rectangles: [{ x: 1, y: 2, width: 3, height: 4 }],
    },
  });
  apply({ type: 'drawguess.guess.submit', text: '苹果', ...window }, 'u1');
  apply({ type: 'drawguess.reaction.send', reaction: 'egg', ...window }, 'u2');
  apply({ type: 'room.profile.update', profile: { displayName: '新昵称' } }, 'u3');
  game.advance(20000);
  apply({ type: 'drawguess.hint.reveal' }, 'system');
  apply({ type: 'drawguess.guess.submit', text: '大熊猫', ...window }, 'u1');
  apply({ type: 'drawguess.stroke.clear', ...window });
});

it('distinguishes a stale drawing baseline from malformed events and envelopes', () => {
  const { commit, window } = drawing();
  const { previous, delta } = commit({ type: 'drawguess.stroke.add', ...window, stroke: brush(1) });
  for (const key of ['turnIndex', 'gameSequence', 'phaseRevision'] as const)
    expect(decodeDrawingDelta(delta)({ ...previous, [key]: previous[key] + 1 })).toBeNull();
  expect(decodeDrawingDelta({ ...delta, strokeCount: 1 })(previous)).toBeNull();
  const event = delta.changes[0];
  for (const change of [
    { ...event, extra: true },
    { ...event, turnIndex: 99 },
    { ...event, stroke: { ...brush(1), points: [{ x: 2, y: 0 }] } },
  ])
    expect(() => decodeDrawingDelta({ ...delta, changes: [change] })).toThrow();
  const frame = createDeltaFrame(
    roomId,
    { gameType: 'drawguess', revision: 15, state: previous },
    null,
    delta,
  );
  for (const invalid of [
    { ...frame, roomId: 'foreign' },
    { ...frame, baseRevision: 13 },
    { ...frame, gameType: 'other' },
    { ...frame, extra: 'field' },
  ])
    expect(() => parseIncrementalFrame(invalid, roomId, 'drawguess')).toThrow();
});

it('measures actual UTF-8 frames for ten sockets plus one drawer receipt per accepted stroke', () => {
  const { game, window, commit } = drawing();
  let oldBroadcast = 0,
    oldReceipt = 0,
    broadcast = 0,
    receipt = 0;
  const totals = [];
  for (let n = 1; n <= 300; n++) {
    const { state, delta } = commit({ type: 'drawguess.stroke.add', ...window, stroke: brush(n) });
    const commandId = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const result = createRoomCommandResult({
      kind: 'committed',
      commandId,
      state,
      revision: 14 + n,
      outcome: { kind: 'success' },
    });
    if (result.kind !== 'committed') throw new Error('Expected committed stroke');
    const { snapshot } = result;
    oldBroadcast += 10 * bytes(createStateUpdateFrame(snapshot, null));
    oldReceipt += bytes(createCommandDecidedFrame(commandId, result));
    broadcast += 10 * bytes(createDeltaFrame(roomId, snapshot, null, delta));
    receipt += bytes(createRevisionReceipt(roomId, result));
    if (n === 50 || n === 100 || n === 300)
      totals.push({
        n,
        oldBroadcast,
        oldReceipt,
        old: oldBroadcast + oldReceipt,
        broadcast,
        receipt,
        total: broadcast + receipt,
      });
    if (n === 300) {
      expect(bytes(createSyncSnapshotFrame('sync', snapshot))).toBe(287516);
      if (state.phase.kind !== 'drawing') throw new Error('Drawing ended early');
      expect(state.phase.strokes.reduce((sum, stroke) => sum + bytes(stroke), 0)).toBe(285852);
      expect(bytes(state.phase.strokes)).toBe(286153);
    }
  }
  const requestId = '0'.repeat(36);
  const probe = {
    up: bytes(createSyncFrame('drawguess', requestId, 314)),
    down: bytes(createSyncCurrentFrame(requestId, 314)),
  };
  process.stdout.write(`${JSON.stringify({ totals, probe })}\n`);
  expect(totals.map((sample) => sample.old)).toEqual([14112114, 54436612, 478090192]);
  expect({ oldBroadcast, oldReceipt }).toEqual({ oldBroadcast: 434582720, oldReceipt: 43507472 });
  for (const sample of totals) expect(sample.total).toBeLessThan(sample.old / 10);
  game.expectReject(
    { type: 'drawguess.stroke.add', ...window, stroke: brush(301) },
    DRAWGUESS_REASONS.strokeLimit,
  );
}, 30000);
