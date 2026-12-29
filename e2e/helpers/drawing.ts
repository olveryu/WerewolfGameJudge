import type { Locator, Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';

const colors = ['黑色', '红色', '蓝色', '绿色'];

/** Use raw browser presses: a locator action on the canvas would wait out a closing scrim. */
export async function drawColorRows(page: Page, canvas: Locator, touch: boolean) {
  await expect(canvas).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Drawing surface has no bounds');
  const session = touch ? await page.context().newCDPSession(page) : null;
  try {
    for (const [index, name] of colors.entries()) {
      await page.getByTestId(TESTIDS.drawingToolbarColorButton).click();
      await page.getByTestId(TESTIDS.drawingToolbarColorSwatch(name)).click();
      for (let row = 0; row < 3; row++) {
        const y = box.y + (box.height * (index * 3 + row + 1)) / 13;
        const start = box.x + box.width * 0.2;
        const end = box.x + box.width * 0.8;
        if (session) {
          await session.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: start, y }],
          });
          await session.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: end, y }],
          });
          await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
          await page.mouse.move(start, y);
          await page.mouse.down();
          await page.mouse.move(end, y, { steps: 3 });
          await page.mouse.up();
        }
      }
    }
  } finally {
    await session?.detach();
  }
  await expectColorRows(canvas);
}

/** Compare paint at normalized row centers on the committed canvas or a decoded final PNG. */
export async function expectColorRows(target: Locator) {
  await expect
    .poll(() =>
      target.evaluate((element) => {
        const layer = element.previousElementSibling;
        const copy = document.createElement('canvas');
        if (element instanceof HTMLImageElement && element.naturalWidth) {
          copy.width = element.naturalWidth;
          copy.height = element.naturalHeight;
          copy.getContext('2d')!.drawImage(element, 0, 0);
        }
        const source = element instanceof HTMLImageElement ? copy : layer;
        if (!(source instanceof HTMLCanvasElement)) throw new Error('Missing committed canvas');
        const context = source.getContext('2d')!;
        return Array.from({ length: 12 }, (_, index) => {
          const y = Math.round((source.height * (index + 1)) / 13);
          const data = context.getImageData(Math.floor(source.width / 2), y - 3, 1, 7).data;
          const rgb = [
            [23, 23, 23],
            [229, 72, 77],
            [52, 120, 246],
            [46, 157, 99],
          ][Math.floor(index / 3)]!;
          return Array.from({ length: 7 }, (_, pixel) => pixel).some((pixel) =>
            rgb.every((value, channel) => Math.abs(data[pixel * 4 + channel]! - value) < 12),
          );
        });
      }),
    )
    .toEqual(Array.from({ length: 12 }, () => true));
}
