/**
 * A mounted entrance's effect magnification (`effectScale`, the reward stills' bake): both effect
 * layers scale about the square's centre, the avatar's cover does not, and a room's scale of
 * `ROOM_ENTRANCE_EFFECT_SCALE` leaves the layers untransformed.
 */
import type { Container } from 'pixi.js';

import {
  type EntranceGeometry,
  type EntranceSpec,
  pose,
  ROOM_ENTRANCE_EFFECT_SCALE,
} from '@/scene/entrance';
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
  x: 10,
  y: 20,
  size: 64,
  cornerRadius: 8,
  pivotX: 32,
  pivotY: 32,
  coverage: { x: 4, y: 4, width: 56, height: 56, radius: 8 },
};

const host: EntranceHost = {
  resolution: 1,
  setAnimating: () => {},
  unmount: () => {},
};

const callbacks = { applyAvatar: () => {}, onActiveChange: () => {} };

/** The container's children in mount order: clip, beneath, the avatar's cover, above. */
function parts(entrance: MountedEntrance) {
  const [, beneath, cover, above] = entrance.container.children;
  if (!beneath || !cover || !above) throw new Error('entrance is missing a layer');
  return { beneath, cover, above };
}

function transformOf(view: Container) {
  return { x: view.position.x, y: view.position.y, sx: view.scale.x, sy: view.scale.y };
}

describe('MountedEntrance effect scale', () => {
  it('plays rooms unmagnified', () => {
    expect(ROOM_ENTRANCE_EFFECT_SCALE).toBe(1);
  });

  it('leaves the layers untransformed at the room scale', () => {
    const entrance = new MountedEntrance(
      spec,
      noImages,
      callbacks,
      host,
      ROOM_ENTRANCE_EFFECT_SCALE,
    );
    entrance.setGeometry(geometry);
    const { beneath, above } = parts(entrance);
    expect(transformOf(beneath)).toEqual({ x: 0, y: 0, sx: 1, sy: 1 });
    expect(transformOf(above)).toEqual({ x: 0, y: 0, sx: 1, sy: 1 });
  });

  it('magnifies both effect layers about the square centre, not the avatar cover', () => {
    const entrance = new MountedEntrance(spec, noImages, callbacks, host, 2);
    entrance.setGeometry(geometry);
    const { beneath, cover, above } = parts(entrance);
    expect(transformOf(beneath)).toEqual({ x: -32, y: -32, sx: 2, sy: 2 });
    expect(transformOf(above)).toEqual({ x: -32, y: -32, sx: 2, sy: 2 });
    expect(transformOf(cover)).toEqual({ x: 0, y: 0, sx: 1, sy: 1 });
  });

  it.each([0, -1, Number.NaN])('fails fast on effect scale %s', (scale) => {
    expect(() => new MountedEntrance(spec, noImages, callbacks, host, scale)).toThrow(/testEnter/);
  });
});
