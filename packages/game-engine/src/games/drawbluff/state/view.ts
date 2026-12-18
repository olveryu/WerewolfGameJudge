import { z } from 'zod';

import { parseConfig } from '../../../platform/config/parseConfig';
import {
  finishObject,
  parseBoolean,
  parseChoice,
  parseInteger,
  parseNonEmptyString,
  parseNullable,
  parseObject,
} from '../../../platform/protocol/runtimeDecoder';
import { parseRoomRoster } from '../../../platform/room/roster';
import { DRAWBLUFF_WORD_CHOICE_COUNT } from '../domain/match';
import type { DrawbluffMatchView } from '../domain/matchView';
import { normalizeDrawbluffRoom } from './normalize';
import { parseDrawbluffPhase } from './parseState';
import { DRAWBLUFF_CONFIG_SCHEMA, DRAWBLUFF_GAME_TYPE, type DrawbluffRoomBase } from './types';

const seat = z.int().nonnegative();
const counts = z.record(z.string().regex(/^(0|[1-9]\d*)$/), z.int().nonnegative());
const reactions = z.record(z.string().regex(/^(0|[1-9]\d*)$/), z.enum(['flower', 'egg', 'tomato']));
const vote = z.strictObject({ seat, optionId: z.string().min(1) });
const choice = z.strictObject({
  id: z.string().min(1),
  text: z.string().min(1),
  authorSeat: seat.nullable(),
});
const viewSchema: z.ZodType<DrawbluffMatchView> = z.strictObject({
  stage: z.enum([
    'waitingWords',
    'wordError',
    'wordSelect',
    'drawing',
    'collecting',
    'writing',
    'voting',
    'reveal',
    'ended',
  ]),
  round: z.int().positive(),
  rounds: z.int().min(1).max(3),
  seats: z.array(seat).min(4).max(15),
  wordError: z.enum(['inventory', 'failure']).nullable(),
  privateWordChoices: z.array(
    z.strictObject({
      seat,
      options: z.array(z.string().min(1)).length(DRAWBLUFF_WORD_CHOICE_COUNT),
      selected: z.string().min(1).nullable(),
    }),
  ),
  selectedWordSeats: z.array(seat),
  pictureIndex: z.int().nonnegative(),
  pictureCount: z.int().positive(),
  currentPicture: z.strictObject({ artistSeat: seat, entryId: z.string().min(1) }).nullable(),
  privatePictures: z.array(
    z.strictObject({
      artistSeat: seat,
      prompt: z.string().min(1),
      entryId: z.string().min(1).nullable(),
      reservation: z
        .strictObject({
          submissionId: z.string().min(1),
          entryId: z.string().min(1),
        })
        .nullable(),
    }),
  ),
  readyDrawingSeats: z.array(seat),
  submittedDrawingSeats: z.array(seat),
  submittedAnswerSeats: z.array(seat),
  submittedVoteSeats: z.array(seat),
  ownAnswers: z.array(z.strictObject({ seat, text: z.string().min(1) })),
  choices: z.array(
    z.strictObject({
      id: z.string().min(1),
      text: z.string().min(1),
      ownSeats: z.array(seat),
      authorSeat: seat.nullable(),
      isTruth: z.boolean().nullable(),
    }),
  ),
  votes: z.array(vote),
  deadlineAt: z.int().nonnegative().nullable(),
  reactions,
  scores: counts,
  gains: counts,
  history: z.array(
    z.strictObject({
      round: z.int().positive(),
      artistSeat: seat,
      prompt: z.string().min(1),
      entryId: z.string().min(1),
      choices: z.array(choice),
      votes: z.array(vote),
      reactions,
      gains: counts,
    }),
  ),
});

export interface DrawbluffView extends DrawbluffRoomBase {
  readonly match: DrawbluffMatchView | null;
}

export function parseDrawbluffView(value: unknown): DrawbluffView {
  const path = 'DrawbluffView';
  const raw = parseObject(value, path);
  const view = normalizeDrawbluffRoom(
    finishObject(
      raw,
      {
        gameType: parseChoice(raw.gameType, `${path}.gameType`, [DRAWBLUFF_GAME_TYPE]),
        roomCode: parseNonEmptyString(raw.roomCode, `${path}.roomCode`),
        hostUserId: parseNonEmptyString(raw.hostUserId, `${path}.hostUserId`),
        phase: parseDrawbluffPhase(raw.phase, `${path}.phase`),
        phaseRevision: parseInteger(raw.phaseRevision, `${path}.phaseRevision`),
        config: parseConfig(DRAWBLUFF_CONFIG_SCHEMA, raw.config, `${path}.config`),
        roster: parseRoomRoster(raw.roster, `${path}.roster`),
        gameSequence: parseInteger(raw.gameSequence, `${path}.gameSequence`),
        xpSettled: parseBoolean(raw.xpSettled, `${path}.xpSettled`),
        match: parseNullable(raw.match, `${path}.match`, (input) => viewSchema.parse(input)),
      },
      path,
    ),
  );
  if ((view.phase.kind === 'lobby') !== (view.match === null))
    throw new Error('Invalid Drawbluff view lifecycle');
  if (view.match !== null && (view.phase.kind === 'ended') !== (view.match.stage === 'ended'))
    throw new Error('Invalid Drawbluff view end state');
  return view;
}
