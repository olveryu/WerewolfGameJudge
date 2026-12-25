import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { test } from '../fixtures/playground.fixture';
import { PLAYGROUND_SWEEP_MS } from '../helpers/budgets';
import { PlaygroundPage, type PlaygroundScene } from '../pages/PlaygroundPage';

test.describe.configure({ mode: 'default' });
test.use({ viewport: { width: 1440, height: 1080 }, reducedMotion: 'reduce' });

/** Reuse the dedicated gallery captures, whose camera and focus differ from a direct link. */
function galleryBaseline({ group, scene }: PlaygroundScene) {
  if (group !== 'ui-components') return null;
  if (scene.startsWith('menu-')) return `gallery-room-${scene}.png`;
  if (scene.startsWith('ranking-') || scene.startsWith('overlay-')) return `gallery-${scene}.png`;
  return null;
}

test('all registered offline scenes render, expose named controls and produce review evidence', async ({
  openScene,
  playground,
}, info) => {
  test.setTimeout(PLAYGROUND_SWEEP_MS);
  let scenes: PlaygroundScene[] = [];
  await openScene(async (page) => {
    scenes = await new PlaygroundPage(page, playground).catalogue();
  });
  expect(scenes.length).toBeGreaterThan(0);
  await info.attach('coverage.json', {
    contentType: 'application/json',
    body: JSON.stringify(
      scenes.map((entry) => ({ ...entry, visual: galleryBaseline(entry) ?? 'candidate' })),
      null,
      2,
    ),
  });
  for (const entry of scenes) {
    const name = `${entry.group}-${entry.scene}`;
    await test.step(name, async () => {
      await openScene(async (page) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const screen = new PlaygroundPage(page, playground);
        await screen.openScene(entry);
        expect.soft(await screen.audit(), name).toEqual([]);
        if (!galleryBaseline(entry)) {
          await info.attach(`${name}.png`, {
            contentType: 'image/png',
            body: await page.screenshot({ animations: 'disabled', scale: 'css' }),
          });
        }
      });
    });
  }
});

test('a witch owns her seat confirmation across viewer switches and can cancel or commit', async ({
  openScene,
  playground,
}) => {
  await openScene(async (page) => {
    const screen = new PlaygroundPage(page, playground);
    const zone = screen.active.getByTestId(TESTIDS.roomActionZone);
    const seat = screen.active.getByTestId(TESTIDS.seatTilePressable(2));
    const confirm = screen.active.getByTestId(TESTIDS.roomActionZoneConfirm);
    await test.step('only the witch retains her open configuration panel', async () => {
      await screen.openRoom('werewolf', 'witch', 'player_9');
      const close = screen.active.getByTestId(TESTIDS.roomDialogCloseButton);
      await screen.active.getByTestId(TESTIDS.roomConfigurationButton).click();
      await expect(close).toBeVisible();
      await screen.switchTo('host-uid');
      await expect(close).toHaveCount(0);
      await screen.switchTo('player_9');
      await close.click();
      await expect(close).toBeHidden();
    });
    await test.step('pick a target as the witch', async () => {
      await expect(zone).toContainText('今晚遇袭');
      await seat.click();
      await expect(confirm).toBeEnabled();
    });
    await test.step('the host sees neither the victim nor the pending action', async () => {
      await screen.switchTo('host-uid');
      await expect(zone).toBeVisible();
      await expect(zone).not.toContainText(/用毒药|今晚遇袭|解药/);
      await expect(confirm).toHaveCount(0);
    });
    await test.step('return to the same selection, cancel and submit a new choice', async () => {
      await screen.switchTo('player_9');
      await expect(confirm).toBeEnabled();
      await screen.active.getByTestId(TESTIDS.roomActionZoneCancel).click();
      await expect(seat).toHaveAttribute('aria-pressed', 'false');
      await seat.click();
      await expect(confirm).toHaveAttribute('data-armed', 'true');
      await confirm.click();
      await expect(confirm).toBeHidden();
      await screen.switchTo('host-uid');
      const resume = screen.active.getByTestId(TESTIDS.alertButton(0));
      await expect(resume).toHaveText('继续游戏');
      await resume.press('Enter');
      await expect(screen.active.getByTestId(TESTIDS.roomScreenRoot)).toContainText('猎人');
      await screen.switchTo('player_9');
      await expect(zone).not.toContainText('确认毒杀');
    });
  });
});

test('story authors keep private drafts but share progress until reset', async ({
  openScene,
  playground,
}) => {
  await openScene(async (page) => {
    const screen = new PlaygroundPage(page, playground);
    const editor = screen.active.getByTestId(TESTIDS.storyRelayEditor);
    const room = screen.active.getByTestId(TESTIDS.roomScreenRoot);
    await test.step('write two independent drafts in one four-seat room', async () => {
      await screen.openRoom('storyrelay', 'writing', 'host-1');
      await editor.fill('第一份草稿');
      await screen.switchTo('u1');
      await expect(editor).toHaveValue('');
      await editor.fill('第二份草稿');
    });
    await test.step('submit only the first and observe progress from the second', async () => {
      await screen.switchTo('host-1');
      await expect(editor).toHaveValue('第一份草稿');
      await screen.active.getByTestId(TESTIDS.storyRelayReady).click();
      await expect(room).toContainText(/已交\s*1\s*\/\s*4/);
      await screen.switchTo('u1');
      await expect(editor).toHaveValue('第二份草稿');
      await expect(room).toContainText(/已交\s*1\s*\/\s*4/);
      await expect(room).not.toContainText('第一份草稿');
    });
    await test.step('reset drops drafts and the shared submission', async () => {
      await page.getByTestId(TESTIDS.playgroundReset).click();
      await expect(editor).toHaveValue('');
      await expect(room).toContainText(/已交\s*0\s*\/\s*4/);
    });
  });
});
