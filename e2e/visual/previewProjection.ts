import type { Page } from '@playwright/test';
import { z } from 'zod';

import { openGalleryScene } from '../../packages/web/build-plugins/previewGallery';
import { drawbluffScenes, type DrawbluffScreen } from '../../packages/web/preview/drawbluffScenes';
import type { RoomFixture } from '../../packages/web/preview/room-fixtures';
import { roomObservation } from '../../packages/web/preview/roomObservation';
import { sceneLink } from '../../packages/web/preview/sceneLink';
import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';

let origin: string;
const plans = new WeakMap<Page, ReturnType<typeof roomObservation> & { recipe: string }>();

/** The Playwright worker owns this server for the lifetime of its visual tests. */
export function registerOrigin(url: string) {
  origin = url;
}

export function plannedProjection(page: Page) {
  const entry = plans.get(page);
  if (!entry) return null;
  const { group, scene, actor, seat, recipe } = entry;
  return { group, scene, actor, seat, recipe, ...page.viewportSize() };
}

export async function openReference(page: Page, fixture: RoomFixture, recipe: string) {
  const viewer = fixture.identity.viewerUserId ?? fixture.identity.hostUserId;
  const planned = { ...roomObservation(fixture.state, viewer), recipe };
  plans.set(page, planned);
  const link = sceneLink(planned.group, recipe, viewer);
  await openGalleryScene(page, { link: origin + link, room: true }, false);
  const actual = await readProjection(page);
  expect(actual).toMatchObject(planned);
  expect(actual?.route).toBe(planned.group === 'toolbox' ? '/room/1234' : '/room/4827');
  await page.mouse.move(0, 0);
}

const projection = z.object({
  recipe: z.string(),
  group: z.string(),
  scene: z.string(),
  actor: z.string(),
  seat: z.number().nullable(),
  viewer: z.string(),
  route: z.string(),
});

/** Read the authenticated room's projection, not its requested viewer. */
export async function readProjection(page: Page) {
  const url = new URL(page.url());
  if (url.pathname !== '/preview/') return null;
  const data = await page
    .getByTestId(TESTIDS.playgroundProjection)
    .getAttribute('data-preview-projection');
  if (!data) throw new Error('Missing Playground room projection');
  const observed = projection.parse(JSON.parse(data));
  expect(observed.recipe).toBe(url.searchParams.get('phase'));
  expect(observed.viewer).toBe(url.searchParams.get('viewer'));
  return observed;
}

export function drawbluffPlan(screen: DrawbluffScreen, checkpoint: string = screen) {
  const [, scene, viewer, seat] = drawbluffScenes[screen];
  return {
    annotation: {
      type: 'visual-plan',
      description: JSON.stringify({
        group: 'drawbluff',
        scene,
        seat,
        actor:
          viewer === 'host'
            ? seat === null
              ? 'host-spectator'
              : 'host'
            : seat === null
              ? 'spectator'
              : 'player',
        recipe: `ref-${screen}`,
        checkpoint: `drawbluff-${checkpoint}`,
        provider: 'preview',
        recipeVersion: 1,
        targetSeat: null,
        project: 'visual-390',
        width: 390,
        height: 844,
        textPercent: 100,
      }),
    },
  };
}

export async function enterDrawbluffScene(page: Page, origin: string, screen: DrawbluffScreen) {
  const viewer = drawbluffScenes[screen][2];
  const link = sceneLink('drawbluff', `ref-${screen}`, viewer);
  await openGalleryScene(page, { link: origin + link, room: true });
  const actual = await readProjection(page);
  expect(actual?.viewer).toBe(viewer);
  expect(actual?.route).toBe('/room/1234');
  await page.mouse.move(0, 0);
}
