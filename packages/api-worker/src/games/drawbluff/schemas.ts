/** Strict external schemas for the Drawbluff Worker module boundary. */
import {
  DRAWBLUFF_ANSWER_MAX_LENGTH,
  DRAWBLUFF_CONFIG_SCHEMA,
  type DrawbluffConfig,
  type DrawbluffInternalCommand,
  type DrawbluffPublicCommand,
} from '@game-judge/game-engine/games/drawbluff/public';
import { DRAWING_REPLAY_REFERENCE } from '@game-judge/game-engine/platform/drawing/replay';
import { z } from 'zod';

import { definePublicCommandOptions } from '../../platform/room/commandOptions';
import { ROOM_PUBLIC_COMMAND_SCHEMAS } from '../../platform/room/commandSchemas';
import { configSchemaToZod } from '../../platform/room/configSchemaZod';

const drawbluffConfigSchema: z.ZodType<DrawbluffConfig> =
  configSchemaToZod(DRAWBLUFF_CONFIG_SCHEMA);

export const drawbluffCreateConfigSchema: z.ZodType<DrawbluffConfig> = drawbluffConfigSchema;

const pictureFields = {
  gameSequence: z.int().nonnegative(),
  round: z.int().positive(),
  pictureIndex: z.int().nonnegative(),
};

const task = { ...pictureFields, stage: z.enum(['drawing', 'writing']) };
const drawbluffPublicCommandOptions = definePublicCommandOptions<DrawbluffPublicCommand>()([
  z.strictObject({ type: z.literal('drawbluff.task.ready'), ...task, ready: z.boolean() }),
  z.strictObject({ type: z.literal('drawbluff.task.empty'), ...task }),
  z.strictObject({ type: z.literal('drawbluff.task.skip'), ...task, seat: z.int().nonnegative() }),
  ...ROOM_PUBLIC_COMMAND_SCHEMAS,
  z.strictObject({
    type: z.literal('drawbluff.config.update'),
    config: drawbluffConfigSchema,
  }),
  z.strictObject({ type: z.literal('drawbluff.game.begin') }),
  z.strictObject({
    type: z.literal('drawbluff.game.restart'),
    gameSequence: z.number().int().nonnegative(),
    wasEnded: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('drawbluff.word.choose'),
    gameSequence: z.int().nonnegative(),
    round: z.int().positive(),
    word: z.string().min(1),
  }),
  z.strictObject({
    type: z.literal('drawbluff.drawing.reserve'),
    gameSequence: z.int().nonnegative(),
    round: z.int().positive(),
  }),
  z.strictObject({
    type: z.literal('drawbluff.answer.submit'),
    ...pictureFields,
    text: z.string().min(1).max(DRAWBLUFF_ANSWER_MAX_LENGTH),
  }),
  z.strictObject({
    type: z.literal('drawbluff.vote.submit'),
    ...pictureFields,
    optionId: z.string().min(1),
  }),
  z.strictObject({
    type: z.literal('drawbluff.reaction.submit'),
    ...pictureFields,
    reaction: z.enum(['flower', 'egg', 'tomato']),
  }),
  z.strictObject({ type: z.literal('drawbluff.picture.advance'), ...pictureFields }),
]);

export const drawbluffPublicCommandSchema: z.ZodType<DrawbluffPublicCommand> = z.discriminatedUnion(
  'type',
  drawbluffPublicCommandOptions,
);

export const drawbluffInternalCommandSchema: z.ZodType<DrawbluffInternalCommand> =
  z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('drawbluff.phase.settleExpired') }),
    z.strictObject({
      type: z.literal('drawbluff.words.failed'),
      gameSequence: z.int().nonnegative(),
      round: z.int().positive(),
      reason: z.enum(['inventory', 'failure']),
    }),
    z.strictObject({
      type: z.literal('drawbluff.words.dealt'),
      gameSequence: z.int().nonnegative(),
      round: z.int().positive(),
      prompts: z.array(z.string().min(1)).readonly(),
    }),
    z.strictObject({
      type: z.literal('drawbluff.drawing.committed'),
      gameSequence: z.int().nonnegative(),
      round: z.int().positive(),
      seat: z.int().nonnegative(),
      media: z.strictObject({
        entryId: z.string().min(1),
        objectKey: z.string().min(1),
        byteLength: z.int().positive(),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
        replay: DRAWING_REPLAY_REFERENCE.nullish(),
      }),
    }),
  ]);
