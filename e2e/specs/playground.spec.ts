import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { test } from '../fixtures/playground.fixture';
import { PLAYGROUND_SWEEP_MS } from '../helpers/budgets';
import { MobileQuality } from '../helpers/mobileQuality';
import { PlaygroundPage, type PlaygroundScene } from '../pages/PlaygroundPage';

test.describe.configure({ mode: 'default' });
test.use({ viewport: { width: 1440, height: 1080 }, hasTouch: true, isMobile: true });

const weekly = process.env.E2E_BUNDLE_SHARD === 'mobile-weekly';

/** Reuse the dedicated gallery captures, whose camera and focus differ from a direct link. */
function galleryBaseline({ group, scene }: PlaygroundScene) {
  if (group !== 'ui-components') return null;
  if (scene.startsWith('menu-')) return `gallery-room-${scene}.png`;
  if (scene.startsWith('ranking-') || scene.startsWith('overlay-')) return `gallery-${scene}.png`;
  return null;
}

test.describe('Mobile catalogue', () => {
  test.describe.configure({ retries: 0 });
  test('all registered scenes pass the mobile UI quality gate', async ({
    openScene,
    playground,
  }, info) => {
    test.setTimeout(PLAYGROUND_SWEEP_MS);
    let scenes: PlaygroundScene[] = [];
    await openScene(async (page) => {
      scenes = await new PlaygroundPage(page, playground).catalogue();
    });
    expect(scenes.length).toBeGreaterThan(0);
    const quality = new MobileQuality();
    const sample = new Set([
      'ui-home/home',
      'ui-home/join',
      'ui-home/config-werewolf',
      'ui-components/overlay-decision',
      'ui-components/overlay-info-tall',
      'werewolf/sheriff',
      'storyrelay/writing',
    ]);
    const widths = weekly
      ? ([
          [430, 932],
          [599, 844],
          [600, 844],
          [700, 900],
          [768, 1024],
          [839, 900],
          [840, 900],
          [1024, 768],
        ] as const)
      : [];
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
          const failed = await quality.check(page, entry);
          if (failed || !galleryBaseline(entry)) {
            await info.attach(`${name}.png`, {
              contentType: 'image/png',
              body: await page.screenshot({ animations: 'disabled', scale: 'css' }),
            });
          }
          if (!sample.delete(`${entry.group}/${entry.scene}`)) return;
          for (const [width, height] of [[320, 568], [466, 600], [844, 390], ...widths] as const) {
            await page.setViewportSize({ width, height });
            if (await quality.check(page, entry))
              await info.attach(`${name}-${width}x${height}.png`, {
                contentType: 'image/png',
                body: await page.screenshot(),
              });
          }
          if (weekly) {
            await page.setViewportSize({ width: 390, height: 844 });
            await page.evaluate(() =>
              document.documentElement.style.setProperty('--preview-scale', '200%'),
            );
            if (await quality.check(page, entry, 200))
              await info.attach(`${name}-200.png`, {
                contentType: 'image/png',
                body: await page.screenshot(),
              });
          }
        });
      });
    }
    expect([...sample], 'Missing mobile matrix scenes').toEqual([]);
    await quality.report(info);
  });
});

if (weekly) {
  test('weekly room switching retains a playable editor and records resource trends', async ({
    openScene,
    playground,
  }, info) => {
    await openScene(async (page) => {
      const screen = new PlaygroundPage(page, playground);
      await screen.openRoom('storyrelay', 'writing', 'host-1');
      const session = await page.context().newCDPSession(page);
      await session.send('Performance.enable');
      const samples = [];
      for (let cycle = 1; cycle <= 12; cycle++) {
        const start = performance.now();
        await screen.switchTo('u1');
        await screen.switchTo('host-1');
        await expect(screen.active.getByTestId(TESTIDS.storyRelayEditor)).toBeEditable();
        const switchPairMs = performance.now() - start;
        const { metrics } = await session.send('Performance.getMetrics');
        samples.push({
          cycle,
          switchPairMs,
          metrics: metrics.filter((item) =>
            ['JSHeapUsedSize', 'Nodes', 'Documents', 'LayoutDuration'].includes(item.name),
          ),
        });
      }
      await session.detach();
      await info.attach('mobile-trends.json', {
        contentType: 'application/json',
        body: JSON.stringify(samples),
      });
    });
  });
}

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
      await screen.active.getByTestId(TESTIDS.roomMenuButton).tap();
      const menu = screen.active.getByTestId(TESTIDS.roomMenuSheet);
      await expect(menu).toBeVisible();
      await menu.getByTestId(TESTIDS.roomConfigurationButton).tap();
      await expect(menu).toBeHidden();
      await expect(close).toBeVisible();
      await screen.switchTo('host-uid');
      await expect(close).toHaveCount(0);
      await screen.switchTo('player_9');
      await close.tap();
      await expect(close).toBeHidden();
    });
    await test.step('pick a target as the witch', async () => {
      await expect(zone).toContainText('今晚遇袭');
      await seat.tap();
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
      await screen.active.getByTestId(TESTIDS.roomActionZoneCancel).tap();
      await expect(seat).toHaveAttribute('aria-pressed', 'false');
      await seat.tap();
      await expect(confirm).toHaveAttribute('data-armed', 'true');
      await confirm.tap();
      await expect(confirm).toBeHidden();
      await screen.switchTo('host-uid');
      const resume = screen.active.getByTestId(TESTIDS.alertButton(0));
      await expect(resume).toHaveText('继续游戏');
      await resume.tap();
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
      await screen.active.getByTestId(TESTIDS.storyRelayReady).tap();
      await expect(room).toContainText(/已交\s*1\s*\/\s*4/);
      await screen.switchTo('u1');
      await expect(editor).toHaveValue('第二份草稿');
      await expect(room).toContainText(/已交\s*1\s*\/\s*4/);
      await expect(room).not.toContainText('第一份草稿');
    });
    await test.step('reset drops drafts and the shared submission', async () => {
      await page.getByTestId(TESTIDS.playgroundReset).tap();
      await expect(editor).toHaveValue('');
      await expect(room).toContainText(/已交\s*0\s*\/\s*4/);
    });
  });
});
