/**
 * The avatar cover of a mounted entrance: one erasing rounded box built synchronously from the
 * measured geometry (no image to load), shown on the first frame whenever the spec draws behind
 * the avatar.
 */
import { Graphics } from 'pixi.js';

import { type EntranceGeometry, type EntranceSpec, pose } from '@/scene/entrance';
import { type EntranceHost, entranceImageLookup, MountedEntrance } from '@/scene/stageEntrance';

const noImages = entranceImageLookup('test', new Map());

const spec: EntranceSpec = {
  id: 'testEnter',
  completeMs: 100,
  settleMs: 100,
  clip: 'square',
  avatar: () => [pose({})],
  beneath: () => {},
  above: () => {},
};

const geometry: EntranceGeometry = {
  x: 0,
  y: 0,
  size: 64,
  cornerRadius: 8,
  pivotX: 32,
  pivotY: 32,
  coverage: { x: 4, y: 4, width: 56, height: 56, radius: 14 },
};

const host: EntranceHost = { resolution: 1, setAnimating: () => {}, unmount: () => {} };

function coverOf(entrance: MountedEntrance) {
  const [, , cover] = entrance.container.children;
  if (!cover) throw new Error('entrance has no avatar cover');
  return cover;
}

describe('MountedEntrance avatar cover', () => {
  it('erases one rounded box and draws it on the first frame', () => {
    const applyAvatar = vi.fn();
    const entrance = new MountedEntrance(
      spec,
      noImages,
      { applyAvatar, onActiveChange: () => {} },
      host,
      1,
    );
    entrance.setGeometry(geometry);
    entrance.play();
    entrance.update(1000);

    const cover = coverOf(entrance);
    expect(cover.children).toHaveLength(1);
    const [box] = cover.children;
    expect(box).toBeInstanceOf(Graphics);
    expect(box?.blendMode).toBe('erase');
    expect(cover.visible).toBe(true);
    expect(entrance.container.visible).toBe(true);
    expect(applyAvatar).toHaveBeenCalledOnce();
  });

  it('replaces the box when the avatar is measured again', () => {
    const entrance = new MountedEntrance(
      spec,
      noImages,
      { applyAvatar: () => {}, onActiveChange: () => {} },
      host,
      1,
    );
    entrance.setGeometry(geometry);
    entrance.setGeometry({ ...geometry, coverage: { ...geometry.coverage, radius: 10 } });
    expect(coverOf(entrance).children).toHaveLength(1);
  });
});
