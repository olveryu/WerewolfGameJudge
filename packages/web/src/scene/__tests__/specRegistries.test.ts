import {
  FRAME_IDS,
  type FrameId,
  PET_IDS,
  type PetId,
  SEAT_ANIMATION_IDS,
  type SeatAnimationId,
} from '@game-judge/game-engine/product/rewards';
import { describe, expect, it, vi } from 'vitest';

import { inkArrival } from '@/scene/entrances/ink';
import { loadEntranceSpec } from '@/scene/entrances/registry';
import { inkFrame } from '@/scene/frames/ink';
import { loadFrameSpec } from '@/scene/frames/registry';
import { inkPet } from '@/scene/pets/ink';
import { loadPetSpec } from '@/scene/pets/registry';

/** One ink-built id per registry whose spec builder throws, standing in for a failed load. */
const failing = vi.hoisted(() => {
  const frame: FrameId = 'coralTide';
  const pet: PetId = 'oceanPearl';
  const entrance: SeatAnimationId = 'tidalArrival';
  const builder = <Id extends string, Spec>(failingId: Id, build: (id: Id) => Spec) =>
    vi.fn((id: Id) => {
      if (id === failingId) throw new Error(`Spec "${id}" failed to build`);
      return build(id);
    });
  return { frame, pet, entrance, builder };
});

vi.mock('@/scene/frames/ink', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/scene/frames/ink')>();
  return { ...actual, inkFrame: failing.builder(failing.frame, actual.inkFrame) };
});
vi.mock('@/scene/pets/ink', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/scene/pets/ink')>();
  return { ...actual, inkPet: failing.builder(failing.pet, actual.inkPet) };
});
vi.mock('@/scene/entrances/ink', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/scene/entrances/ink')>();
  return { ...actual, inkArrival: failing.builder(failing.entrance, actual.inkArrival) };
});

async function expectOnePromisePerId<Id extends string>(
  ids: readonly Id[],
  load: (id: Id) => Promise<{ readonly id: string }>,
): Promise<void> {
  const [first, second] = ids;
  if (first === undefined || second === undefined) throw new Error('catalog has under 2 ids');
  const loading = load(first);
  expect(load(first)).toBe(loading);
  expect(load(second)).not.toBe(loading);
  await expect(loading).resolves.toMatchObject({ id: first });
  expect(load(first)).toBe(loading);
}

async function expectFailureKept<Id extends string>(
  id: Id,
  load: (id: Id) => Promise<unknown>,
  build: (id: Id) => unknown,
): Promise<void> {
  const loading = load(id);
  await expect(loading).rejects.toThrow(`Spec "${id}" failed to build`);
  expect(load(id)).toBe(loading);
  expect(vi.mocked(build).mock.calls.filter(([called]) => called === id)).toHaveLength(1);
}

/**
 * Seats read these specs with `use()`, which re-renders on settle and must meet the same promise
 * again: a fresh promise per call would suspend the seat forever, and a fresh attempt after a
 * failure would suspend it again instead of reaching the error boundary.
 */
describe('decoration spec registries: one promise per id, shared by every call', () => {
  it('frames', () => expectOnePromisePerId(FRAME_IDS, loadFrameSpec));
  it('pets', () => expectOnePromisePerId(PET_IDS, loadPetSpec));
  it('entrances', () => expectOnePromisePerId(SEAT_ANIMATION_IDS, loadEntranceSpec));
});

describe('decoration spec registries: a failed load keeps its rejection', () => {
  it('frames', () => expectFailureKept(failing.frame, loadFrameSpec, inkFrame));
  it('pets', () => expectFailureKept(failing.pet, loadPetSpec, inkPet));
  it('entrances', () => expectFailureKept(failing.entrance, loadEntranceSpec, inkArrival));
});
