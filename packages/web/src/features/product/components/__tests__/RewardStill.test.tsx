import { FRAME_IDS, PET_IDS } from '@game-judge/game-engine/product/rewards';
import { fireEvent, render, type RenderResult } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  bakedRewardStillIds,
  getBakedRewardStillUrl,
} from '@/features/product/stills/rewardStills';

import {
  PREVIEW_STILL_AVATAR,
  RewardStill,
  type StillAvatar,
  type StillReward,
  stillRewardOf,
} from '../RewardStill';

const warn = vi.hoisted(() => vi.fn());
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  const scoped = { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() };
  return { ...actual, log: { ...actual.log, extend: () => scoped } };
});
function first<Id extends string>(ids: readonly Id[]): Id {
  const id = ids[0];
  if (id === undefined) throw new Error('The catalog is empty');
  return id;
}

function mountStill(reward: StillReward, frameAvatar?: StillAvatar): RenderResult {
  return render(<RewardStill reward={reward} frameAvatar={frameAvatar} loading="lazy" />);
}

/** Stills are decorative (`alt=""`), so they have no accessible role to query by. */
function stillOf(view: RenderResult): { box: HTMLElement; art: HTMLImageElement } {
  const box = view.container.querySelector<HTMLElement>('.reward-still');
  const art = view.container.querySelector<HTMLImageElement>('img.reward-still-art');
  if (box === null || art === null) throw new Error('No still rendered');
  return { box, art };
}

describe('stillRewardOf', () => {
  it('maps each stage-drawn reward type to its still', () => {
    expect(stillRewardOf('frame', first(FRAME_IDS))).toEqual({
      kind: 'frame',
      id: first(FRAME_IDS),
    });
    expect(stillRewardOf('roleRevealEffect', first(PET_IDS))).toEqual({
      kind: 'pet',
      id: first(PET_IDS),
    });
    expect(stillRewardOf('seatFlair', 'x')).toEqual({ kind: 'seatFlair', id: 'x' });
    expect(stillRewardOf('seatAnimation', 'y')).toEqual({ kind: 'seatAnimation', id: 'y' });
  });

  it('fails fast when a still has no baked file (an id outside the catalog)', () => {
    expect(() => mountStill(stillRewardOf('frame', 'no-such-frame'))).toThrow(/\[FAIL-FAST\]/);
    expect(() => mountStill(stillRewardOf('roleRevealEffect', 'no-such-pet'))).toThrow(
      /\[FAIL-FAST\]/,
    );
  });
});

describe('RewardStill', () => {
  it('lays a baked frame over the given avatar, bleeding by the frame overflow', () => {
    const id = first(FRAME_IDS);
    const avatar = { userId: 'viewer', avatarUrl: null };
    const { box, art } = stillOf(mountStill({ kind: 'frame', id }, avatar));
    expect(box).toHaveAttribute('data-still', 'frame');
    expect(box.style.getPropertyValue('--reward-still-bleed')).toBe('0.08');
    expect(art).toHaveAttribute('src', getBakedRewardStillUrl('frame', id));
    expect(art).toHaveAttribute('loading', 'lazy');
    expect(box.querySelector('.reward-still-avatar')).not.toBeNull();
  });

  it('frames the preview avatar when no avatar is given', () => {
    const view = mountStill({ kind: 'frame', id: first(FRAME_IDS) });
    const withDefault = view.container.innerHTML;
    view.unmount();
    const explicit = mountStill({ kind: 'frame', id: first(FRAME_IDS) }, PREVIEW_STILL_AVATAR);
    expect(explicit.container.innerHTML).toBe(withDefault);
  });

  it('shows a baked seat flair on its tile, bleeding by the bake margin', () => {
    const id = first(bakedRewardStillIds('seatFlair'));
    const { box, art } = stillOf(mountStill({ kind: 'seatFlair', id }));
    expect(box).toHaveAttribute('data-still', 'seatFlair');
    expect(box.style.getPropertyValue('--reward-still-bleed')).toBe('0.25');
    expect(art).toHaveAttribute('src', getBakedRewardStillUrl('seatFlair', id));
    expect(box.querySelector('.reward-still-avatar')).toBeNull();
  });

  it("shows a pet's baked artwork with no bleed", () => {
    const id = first(PET_IDS);
    const { box, art } = stillOf(mountStill({ kind: 'pet', id }));
    expect(box).toHaveAttribute('data-still', 'pet');
    expect(box.style.getPropertyValue('--reward-still-bleed')).toBe('0');
    expect(art).toHaveAttribute('src', getBakedRewardStillUrl('pet', id));
  });

  it('logs an image that fails to load, with what it was', () => {
    const id = first(bakedRewardStillIds('seatAnimation'));
    const view = mountStill({ kind: 'seatAnimation', id });
    fireEvent.error(stillOf(view).art);
    expect(warn).toHaveBeenCalledWith('Reward still failed to load', {
      kind: 'seatAnimation',
      id,
      url: getBakedRewardStillUrl('seatAnimation', id),
    });
  });
});
