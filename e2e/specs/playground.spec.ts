import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { test } from '../fixtures/playground.fixture';
import { PLAYGROUND_SWEEP_MS } from '../helpers/budgets';
import { layoutSizes, mobileCoverage } from '../helpers/mobileCoverage';
import { MobileQuality } from '../helpers/mobileQuality';
import { probeTargets } from '../helpers/reachability';
import { anySeatTestId } from '../helpers/ui';
import { PlaygroundPage, type PlaygroundScene } from '../pages/PlaygroundPage';

test.describe.configure({ mode: 'default' });
test.use({ viewport: { width: 1440, height: 1080 }, hasTouch: true, isMobile: true });

const extended = process.env.E2E_BUNDLE_SHARD === 'mobile-weekly';

test('extended targets work in a scroll pane but not behind a neighbour or a clip', async ({
  page,
}) => {
  const id = TESTIDS.roomActionZoneConfirm;
  await page.setContent(`<style>
    main { height:100px; overflow:auto; padding:12px }
    button { display:block; position:relative; width:32px; height:32px; margin:150px 12px 12px }
    button::before { content:""; position:absolute; inset:-10px }
    aside { position:absolute; left:69px; top:0; width:8px; height:140px }
  </style><main><button data-testid="${id}">OK</button></main><aside hidden></aside>`);
  const key = page.getByTestId(id);
  expect(await key.evaluateAll(probeTargets, true)).toEqual([]);
  await page.evaluate(() => document.querySelector('aside')?.removeAttribute('hidden'));
  expect(await key.evaluateAll(probeTargets, true)).toContain(`${id}: blocked at 21,0`);
  await page.evaluate(() => document.querySelector('main')?.setAttribute('style', 'overflow:clip'));
  expect(await key.evaluateAll(probeTargets, true)).toContain(`${id}: blocked at 0,0`);
  await key.evaluate((button) => button.setAttribute('tabindex', '-1'));
  expect(await key.evaluateAll(probeTargets, true)).toContain(`${id}: focus`);
  await page.setContent(
    `<button data-testid="${id}" style="margin-top:150vh;width:60px;height:60px">OK</button>`,
  );
  expect(await key.evaluateAll(probeTargets, true)).toEqual([]);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.setContent(`<style>
    main {height:128px; overflow:auto}
    button {display:block; width:60px; height:48px; margin-top:160px}
    footer {position:sticky; bottom:0; height:72px; background:white}
  </style><main><button data-testid="${id}">OK</button><div style="height:160px"></div>
    <footer class="pinned-end-row"></footer></main>`);
  expect(await key.evaluateAll(probeTargets, true)).toEqual([]);
  expect(await key.evaluate((button) => button.parentElement?.scrollTop)).toBe(0);
  await page.evaluate(() =>
    document.querySelector('footer')?.setAttribute('style', 'height:100px'),
  );
  expect(await key.evaluateAll(probeTargets, true)).toContain(`${id}: blocked at 0,21`);
});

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
    let catalogue: PlaygroundScene[] = [];
    await openScene(async (page) => {
      catalogue = await new PlaygroundPage(page, playground).catalogue();
    });
    const { scenes, sample } = mobileCoverage(
      catalogue,
      process.env.E2E_PREFLIGHT && !process.env.CI ? process.env.E2E_PREFLIGHT_GROUPS : undefined,
      extended,
    );
    expect(scenes.length).toBeGreaterThan(0);
    const quality = new MobileQuality();
    await info.attach('coverage.json', {
      contentType: 'application/json',
      body: JSON.stringify(
        scenes.map((entry) => ({
          ...entry,
          visual: galleryBaseline(entry) ?? 'diagnostic on failure',
        })),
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
          if (failed) {
            await info.attach(`${name}.png`, {
              contentType: 'image/png',
              body: await page.screenshot({ animations: 'disabled', scale: 'css' }),
            });
          }
          if (!sample.delete(`${entry.group}/${entry.scene}`)) return;
          for (const [width, height] of layoutSizes(extended)) {
            await page.setViewportSize({ width, height });
            if (await quality.check(page, entry))
              await info.attach(`${name}-${width}x${height}.png`, {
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

if (extended) {
  test('room switching retains a playable editor and records resource trends', async ({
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

test('hunter can read and confirm without scrolling at both card densities', async ({
  openScene,
  playground,
}) => {
  await openScene(async (page) => {
    const screen = new PlaygroundPage(page, playground);
    const zone = page.getByTestId(TESTIDS.roomActionZone);
    const confirm = zone.getByTestId(TESTIDS.roomActionZoneConfirm);
    const lookup = zone.getByTestId(TESTIDS.roomActionZoneLookups);
    const seat = page.getByTestId(TESTIDS.seatTilePressable(2));
    for (const height of [740, 600]) {
      await test.step(`390×${height}`, async () => {
        await page.setViewportSize({ width: 390, height });
        await screen.openScene({
          group: 'werewolf',
          scene: 'hunter',
          label: '猎人',
          room: true,
          link: '/preview/?game=werewolf&phase=hunter&viewer=player_10&page=room&embedded=1',
        });
        const view = zone.getByTestId(TESTIDS.stepInteractionButton('hunterConfirm'));
        await expect(view).toContainText('查看技能状态');
        const diameter = await seat.evaluate((key) => key.getBoundingClientRect().width);
        await view.tap();
        await expect(confirm).toHaveAttribute('data-armed', 'true');
        await expect(confirm).toHaveText('查看');
        const acknowledge = zone.getByTestId(TESTIDS.roomActionZoneAcknowledge);
        for (const answer of [confirm, acknowledge]) {
          await expect(answer).toBeFocused();
          await expect(lookup).toBeInViewport({ ratio: 1 });
          expect(
            await zone.evaluate((node) => [node.scrollTop, node.scrollHeight - node.clientHeight]),
          ).toEqual([0, 0]);
          expect(await seat.evaluate((key) => key.getBoundingClientRect().height)).toBe(diameter);
          const top = await lookup.evaluate((bar) => bar.getBoundingClientRect().top);
          const bottom = await answer.evaluate((key) => {
            const box = key.getBoundingClientRect();
            if (!key.contains(document.elementFromPoint(box.x + box.width / 2, box.bottom - 2)))
              throw new Error('Answer obscured before tap');
            return box.bottom;
          });
          expect(bottom).toBeLessThanOrEqual(top);
          if (answer === acknowledge && height === 600) {
            await page.setViewportSize({ width: 390, height: 405 });
            await expect
              .poll(() => zone.evaluate((node) => node.scrollHeight > node.clientHeight))
              .toBe(true);
            const fixedTop = await answer.evaluate((key) => key.getBoundingClientRect().top);
            const tallest = await page
              .getByTestId(TESTIDS.roomSeatGrid)
              .getByTestId(anySeatTestId(TESTIDS.seatTile))
              .evaluateAll((tiles) =>
                Math.max(...tiles.map((tile) => tile.getBoundingClientRect().height)),
              );
            const contentTop = await page
              .getByTestId(TESTIDS.roomContent)
              .evaluate((node) => node.getBoundingClientRect().top);
            const dockTop = await zone.evaluate((node) => node.getBoundingClientRect().top);
            expect(dockTop - contentTop).toBeGreaterThanOrEqual(tallest);
            await zone.evaluate((node) =>
              node.scrollTo({ top: node.scrollHeight, behavior: 'instant' }),
            );
            expect(await zone.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
            expect(await answer.evaluate((key) => key.getBoundingClientRect().top)).toBe(fixedTop);
            await expect(lookup).toBeInViewport({ ratio: 1 });
            await page.setViewportSize({ width: 390, height });
            await expect
              .poll(() => zone.evaluate((node) => node.scrollHeight - node.clientHeight))
              .toBe(0);
          }
          await answer.tap();
          await expect(answer).toBeHidden();
        }
      });
    }
  });
});

test('rotation preserves the selected seat and keyboard and touch access', async ({
  openScene,
  playground,
}) => {
  await openScene(async (page) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await new PlaygroundPage(page, playground).openScene({
      group: 'werewolf',
      scene: 'witch',
      label: '女巫',
      room: true,
      link: '/preview/?game=werewolf&phase=witch&viewer=player_9&page=room&embedded=1',
    });
    const seat = page.getByTestId(TESTIDS.seatTilePressable(2));
    const cancel = page.getByTestId(TESTIDS.roomActionZoneCancel);
    const confirm = page.getByTestId(TESTIDS.roomActionZoneConfirm);
    await seat.tap();
    await cancel.focus();
    for (const viewport of [
      { width: 844, height: 390 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 512, height: 768 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(seat).toHaveAttribute('aria-pressed', 'true');
      await expect(cancel).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(confirm).toBeFocused();
      await expect(confirm).toBeInViewport({ ratio: 1 });
      await expect(confirm).toHaveCSS('outline-style', /^(?!none$).+/);
      await confirm.tap({ trial: true });
      await page.keyboard.press('Shift+Tab');
      await expect(cancel).toBeFocused();
    }
    await cancel.tap();
    await expect(seat).toHaveAttribute('aria-pressed', 'false');
  });
});

test('a long story draft keeps focus and remains editable across folding and tablet split view', async ({
  openScene,
  playground,
}) => {
  await openScene(async (page) => {
    const screen = new PlaygroundPage(page, playground);
    const entry = (await screen.catalogue()).find(
      ({ group, scene }) => group === 'storyrelay' && scene === 'writing',
    );
    if (!entry) throw new Error('Missing story editor scene');
    await page.setViewportSize({ width: 360, height: 800 });
    await screen.openScene(entry);
    const editor = page.getByTestId(TESTIDS.storyRelayEditor);
    const draft = '沿着海边一直走，直到看见远处灯塔的光。'.repeat(2);
    await editor.fill(draft);
    for (const [width, height] of [
      [768, 1024],
      [1024, 768],
      [512, 768],
      [430, 932],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(editor).toBeFocused();
      await expect(editor).toHaveValue(draft);
      await expect(editor).toBeEditable();
      await page.getByTestId(TESTIDS.storyRelayReady).tap({ trial: true });
    }
    await editor.press('End');
    await editor.press('Backspace');
    await expect(editor).toHaveValue(draft.slice(0, -1));
  });
});

test('offline assistant keeps conversations and notepad permissions per viewer', async ({
  openScene,
  playground,
}) => {
  await openScene(async (page) => {
    const screen = new PlaygroundPage(page, playground);
    const active = screen.active;
    const bubble = active.getByTestId(TESTIDS.assistantBubble);
    const chat = active.getByTestId(TESTIDS.assistantWindow);
    const menu = active.getByTestId(TESTIDS.roomMenuButton);
    await test.step('hide the real bubble and reopen the conversation from the room menu', async () => {
      await screen.openRoom('werewolf', 'ref-maskedDay', 'host-uid');
      await bubble.tap();
      await active.getByTestId(TESTIDS.assistantInput).fill('房主的本地问题');
      await active.getByTestId(TESTIDS.assistantSend).tap();
      await expect(chat).toContainText('离线预览：这是一条模拟回复。');
      await active.getByTestId(TESTIDS.assistantPlacement).tap();
      await active.getByTestId(TESTIDS.assistantToggle).tap();
      await active.getByTestId(TESTIDS.roomDialogCloseButton).tap();
      await active.getByTestId(TESTIDS.assistantClose).tap();
      await expect(chat).toBeHidden();
      await expect(bubble).toBeHidden();
      await menu.tap();
      await active.getByTestId(TESTIDS.assistantMenu).tap();
      await expect(chat).toContainText('房主的本地问题');
    });
    await test.step('a spectator has only their own assistant and cannot analyse notes', async () => {
      await screen.switchTo('preview-observer');
      await bubble.tap();
      await expect(chat).toBeVisible();
      await expect(chat).not.toContainText('房主的本地问题');
      await active.getByTestId(TESTIDS.assistantClose).tap();
      await menu.tap();
      await active.getByTestId(TESTIDS.werewolfNotepadButton).tap();
      await expect(active.getByTestId(TESTIDS.werewolfNotepadClear)).toBeVisible();
      await expect(active.getByTestId(TESTIDS.werewolfNotepadAnalyse)).toHaveCount(0);
      await screen.switchTo('host-uid');
      await expect(chat).toContainText('房主的本地问题');
    });
  });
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

test('browse scenes from the gallery and return to the original tile', async ({
  openScene,
  playground,
}) => {
  await openScene(async (page) => {
    const screen = new PlaygroundPage(page, playground);
    const tile = await screen.openGallery('secrethitler', 'lobby');
    const debug = page.getByTestId(TESTIDS.playgroundDebug);
    await expect(debug).toHaveCount(0);
    await tile.tap();
    const focus = page.getByTestId(TESTIDS.playgroundFocus);
    await expect(focus.getByTestId(TESTIDS.playgroundShot('secrethitler', 'lobby'))).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(
      focus.getByTestId(TESTIDS.playgroundShot('secrethitler', 'viewing')),
    ).toBeVisible();
    expect(page.frames()).toHaveLength(1);
    await page.keyboard.press('Escape');
    await expect(focus).toBeHidden();
    await expect(tile).toBeFocused();
    await tile.tap();
    await debug.tap();
    await expect(screen.active.getByTestId(TESTIDS.roomScreenRoot)).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page).not.toHaveURL(/phase=lobby/);
    await expect(screen.active.getByTestId(TESTIDS.roomScreenRoot)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tile).toBeFocused();
    await page.getByTestId(TESTIDS.playgroundTile('secrethitler', 'review')).tap();
    await debug.tap();
    await expect(screen.active.getByTestId(TESTIDS.roomReviewDialog)).toBeVisible();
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
    await test.step('mark only the first ready and observe progress from the second', async () => {
      await screen.switchTo('host-1');
      await expect(editor).toHaveValue('第一份草稿');
      await screen.active.getByTestId(TESTIDS.storyRelayReady).tap();
      await expect(room).toContainText(/已准备\s*1\s*\/\s*4/);
      await screen.switchTo('u1');
      await expect(editor).toHaveValue('第二份草稿');
      await expect(room).toContainText(/已准备\s*1\s*\/\s*4/);
      await expect(room).not.toContainText('第一份草稿');
    });
    await test.step('reset drops drafts and shared readiness', async () => {
      await screen.reset();
      await expect(editor).toHaveValue('');
      await expect(room).toContainText(/已准备\s*0\s*\/\s*4/);
    });
  });
});
