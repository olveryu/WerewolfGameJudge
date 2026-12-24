/** A live drawing advances only by the events the authority actually committed. */
import { z } from 'zod';

import { parseRoomRoster } from '../../../platform/room/roster';
import type { DrawGuessEvent } from '../domain/decision';
import { evolveDrawGuessState } from '../domain/evolve';
import { isCorrectGuess, isValidGuessText } from '../domain/rules';
import { normalizeDrawGuessState } from './normalize';
import { parseDrawGuessStroke } from './parseState';
import { DRAWGUESS_REACTIONS, type DrawGuessState } from './types';

const index = z.int().nonnegative();
const change = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('drawguess.stroke.added'),
    turnIndex: index,
    stroke: z.unknown().transform((value) => parseDrawGuessStroke(value, 'delta.stroke')),
  }),
  z.strictObject({ type: z.literal('drawguess.stroke.undone'), turnIndex: index }),
  z.strictObject({ type: z.literal('drawguess.strokes.cleared'), turnIndex: index }),
  z.strictObject({ type: z.literal('drawguess.hint.revealed'), count: index }),
  z.strictObject({
    type: z.literal('drawguess.reaction.sent'),
    turnIndex: index,
    seat: index,
    reaction: z.enum(DRAWGUESS_REACTIONS),
  }),
  z.strictObject({
    type: z.literal('drawguess.guess.submitted'),
    turnIndex: index,
    seat: index,
    text: z.string().refine(isValidGuessText),
    correct: z.boolean(),
    at: index,
    guesserScore: index,
    drawerScore: index,
    deadlineAt: index,
  }),
  z.strictObject({
    type: z.literal('roster'),
    roster: z.unknown().transform((value) => parseRoomRoster(value, 'delta.roster')),
  }),
]);
const drawingDelta = z.strictObject({
  gameSequence: index,
  phaseRevision: index,
  turnIndex: index,
  strokeCount: index,
  changes: z.array(change).min(1),
});

/** Phase transitions use full snapshots. Profile updates replace just the roster, never the canvas. */
export function createDrawingDelta(
  previous: DrawGuessState,
  next: DrawGuessState,
  events: readonly DrawGuessEvent[],
) {
  if (
    previous.phase.kind !== 'drawing' ||
    next.phase.kind !== 'drawing' ||
    previous.gameSequence !== next.gameSequence ||
    previous.turnIndex !== next.turnIndex ||
    previous.phaseRevision !== next.phaseRevision
  )
    return undefined;
  const changes = events.map((event): z.input<typeof change> => {
    switch (event.type) {
      case 'drawguess.stroke.added':
      case 'drawguess.stroke.undone':
      case 'drawguess.strokes.cleared':
      case 'drawguess.guess.submitted':
      case 'drawguess.reaction.sent':
      case 'drawguess.hint.revealed':
        return event;
      case 'drawguess.seats.changed':
        return { type: 'roster', roster: next.roster };
      default:
        throw new Error('Unexpected event within a live drawing');
    }
  });
  return {
    gameSequence: previous.gameSequence,
    phaseRevision: previous.phaseRevision,
    turnIndex: previous.turnIndex,
    strokeCount: previous.phase.strokes.length,
    changes,
  };
}

/** Decode before version filtering. A different valid baseline requires authoritative recovery. */
export function decodeDrawingDelta(value: unknown) {
  const delta = drawingDelta.parse(value);
  for (const event of delta.changes) {
    if ('turnIndex' in event && event.turnIndex !== delta.turnIndex)
      throw new Error('Drawing update mixes turns');
  }
  return (base: DrawGuessState): DrawGuessState | null => {
    if (
      base.phase.kind !== 'drawing' ||
      base.gameSequence !== delta.gameSequence ||
      base.phaseRevision !== delta.phaseRevision ||
      base.turnIndex !== delta.turnIndex ||
      base.phase.strokes.length !== delta.strokeCount
    )
      return null;
    let state = base;
    for (const event of delta.changes) {
      if (
        event.type === 'drawguess.stroke.added' &&
        event.stroke.authorSeat !== base.phase.drawerSeat
      )
        throw new Error('Drawing stroke belongs to another seat');
      if (
        event.type === 'drawguess.guess.submitted' &&
        event.correct !== isCorrectGuess(event.text, base.phase.word)
      )
        throw new Error('Drawing guess verdict mismatch');
      state =
        event.type === 'roster'
          ? { ...state, roster: event.roster }
          : evolveDrawGuessState(state, event);
    }
    return normalizeDrawGuessState(state);
  };
}
