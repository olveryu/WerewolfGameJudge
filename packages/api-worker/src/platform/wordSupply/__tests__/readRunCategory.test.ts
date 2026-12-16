/**
 * readRunCategory: a category gone (or unusable) since the trigger fails the workflow run at once
 * with NonRetryableError, logged; any other failure is rethrown unchanged so the step keeps its
 * default retries.
 */
import { wordCategoryIdSchema } from '@game-judge/game-engine/product/wordSupply';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WordCategoryNotFoundError } from '../categories';
import { readRunCategory } from '../wordSupplyWorkflow';

const CATEGORY = {
  id: wordCategoryIdSchema.parse('runCategory'),
  name: '运行分类',
  isAdult: false,
};

afterEach(() => {
  vi.restoreAllMocks();
});

/** The runtime recognizes the non-retryable error by its default name. */
async function failure(promise: Promise<unknown>): Promise<Error> {
  const error = await promise.then(
    () => {
      throw new Error('expected readRunCategory to reject');
    },
    (caught: unknown) => caught,
  );
  if (!(error instanceof Error)) throw new Error('expected an Error');
  return error;
}

describe('readRunCategory', () => {
  it('returns the category it read', async () => {
    await expect(readRunCategory('drawguess', () => Promise.resolve(CATEGORY))).resolves.toBe(
      CATEGORY,
    );
  });

  it('fails a deleted category without retries, logging why', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = await failure(
      readRunCategory('drawguess', () =>
        Promise.reject(new WordCategoryNotFoundError('drawguess', CATEGORY.id)),
      ),
    );
    expect(error.name).toBe('NonRetryableError');
    expect(error.message).toMatch(/^WordCategoryNotFoundError: /);
    expect(JSON.parse(String(warn.mock.lastCall?.[0]))).toMatchObject({
      level: 'warn',
      module: 'drawguess-word-supply',
      msg: 'run category unusable',
      game: 'drawguess',
    });
  });

  it("fails a game's unusable category without retries", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    class Unusable extends Error {}
    const error = await failure(
      readRunCategory(
        'fibking',
        () => Promise.reject(new Unusable('no searches')),
        (caught) => caught instanceof Unusable,
      ),
    );
    expect(error.name).toBe('NonRetryableError');
  });

  it('rethrows any other failure unchanged, keeping the retries', async () => {
    const outage = new Error('D1 unavailable');
    await expect(
      readRunCategory(
        'fibking',
        () => Promise.reject(outage),
        () => false,
      ),
    ).rejects.toBe(outage);
  });
});
