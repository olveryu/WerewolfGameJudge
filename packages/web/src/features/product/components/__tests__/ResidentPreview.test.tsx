/**
 * Resident avatar tile: the stage-drawn decorations, and only they, go through the caller's
 * `wrapDecorations` (the room profile card's scene layer boundary); the avatar stays outside it.
 */
import { render, screen } from '@testing-library/react';
import { createRef, type ReactNode } from 'react';

import { getBakedRewardStillUrl } from '@/features/product/stills/rewardStills';
import type { ResidentDecorations } from '@/scene/residentDecorations';
import { usePrefersReducedMotion } from '@/scene/usePrefersReducedMotion';

import { ResidentAvatarTile } from '../ResidentPreview';

vi.mock('@/scene/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: vi.fn(() => false) }));

// The decorations need the scene stage; their own tests cover it. Here they only mark the spot.
vi.mock('@/features/room/components/RoomSeatScene', () => ({
  RoomSeatResidents: () => <span data-testid="tile-decorations" />,
  RoomSeatSceneCanvas: () => null,
}));

const RESIDENTS: ResidentDecorations = {
  frameId: 'wolfFang',
  flairId: null,
  petId: null,
  entranceId: null,
};

/** jsdom has no layout: this observer reports every observed tile as fully visible. */
class FullyVisibleObserver {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element): void {
    this.callback(
      [{ target, intersectionRatio: 1 } as unknown as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
  disconnect(): void {}
}

beforeEach(() => {
  vi.mocked(usePrefersReducedMotion).mockReturnValue(false);
  vi.stubGlobal('IntersectionObserver', FullyVisibleObserver);
  return () => vi.unstubAllGlobals();
});

function renderTile(wrapDecorations?: (decorations: ReactNode) => ReactNode) {
  render(
    <ResidentAvatarTile
      userId="user-1"
      avatarUrl={null}
      residents={RESIDENTS}
      sceneHostRef={createRef<HTMLDivElement>()}
      wrapDecorations={wrapDecorations}
    />,
  );
}

it('mounts the decorations unwrapped when the caller passes no wrapper', () => {
  renderTile();
  expect(screen.getByTestId('tile-decorations')).toBeInTheDocument();
});

it('keeps a static frame around the avatar without mounting the animated scene in reduced motion', () => {
  vi.mocked(usePrefersReducedMotion).mockReturnValue(true);
  renderTile();
  expect(screen.queryByTestId('tile-decorations')).not.toBeInTheDocument();
  expect(screen.getByRole('img', { name: '头像' })).toBeVisible();
  expect(screen.getByRole('presentation')).toHaveAttribute(
    'src',
    getBakedRewardStillUrl('frame', 'wolfFang'),
  );
});

it('puts the decorations, and not the avatar, inside the caller wrapper', () => {
  renderTile((decorations) => <span data-testid="decoration-wrapper">{decorations}</span>);

  const wrapper = screen.getByTestId('decoration-wrapper');
  expect(wrapper).toContainElement(screen.getByTestId('tile-decorations'));
  expect(wrapper).not.toContainElement(screen.getByRole('img', { name: '头像' }));
});
