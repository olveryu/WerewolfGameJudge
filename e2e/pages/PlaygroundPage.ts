import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { z } from 'zod';

import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { FIRST_LOAD_TIMEOUT_MS } from '../helpers/budgets';
import { gotoWithRetry } from '../helpers/ui';

const sceneSchema = z.object({
  group: z.string().min(1),
  scene: z.string().min(1),
  label: z.string().min(1),
  link: z.string().startsWith('/preview/?'),
  room: z.boolean(),
});
export type PlaygroundScene = z.infer<typeof sceneSchema>;

/** The standalone catalogue and the multi-viewer workbench use the same deep links. */
export class PlaygroundPage {
  constructor(
    private readonly page: Page,
    private readonly origin: string,
  ) {}
  get active() {
    return this.page.getByTestId(TESTIDS.playgroundFrame).contentFrame();
  }
  async catalogue() {
    await gotoWithRetry(this.page, `${this.origin}/preview/?catalogue`);
    const raw = await this.page
      .getByTestId(TESTIDS.playgroundCatalogue)
      .innerText({ timeout: FIRST_LOAD_TIMEOUT_MS });
    const scenes = z.array(sceneSchema).min(1).parse(JSON.parse(raw));
    expect(new Set(scenes.map((item) => `${item.group}/${item.scene}`)).size).toBe(scenes.length);
    return scenes;
  }
  async openScene({ group, scene, link, room }: PlaygroundScene) {
    await gotoWithRetry(this.page, this.origin + link);
    const root = this.page.getByTestId(TESTIDS.playgroundRoot);
    if (!scene.startsWith('menu-'))
      await expect(root).toHaveText(/\S/, { timeout: FIRST_LOAD_TIMEOUT_MS });
    if (group !== 'ui-states')
      await expect(this.page.getByTestId(TESTIDS.loadingScreen)).toBeHidden();
    if (room) await expect(this.page.getByTestId(TESTIDS.roomScreenRoot)).toBeVisible();
    if (group === 'werewolf' && scene.startsWith('night-'))
      await expect(this.page.getByTestId(TESTIDS.roomBoardStatus)).toContainText('行动');
    if (group === 'ui-roles')
      await expect(this.page.getByTestId(TESTIDS.roleIntroCloseButton)).toBeVisible();
    if (group === 'ui-admin' && scene !== 'admin-login')
      await expect(this.page.getByTestId(TESTIDS.adminLoginScreen)).toHaveCount(0);
    if (scene.startsWith('overlay-'))
      await expect(this.page.getByTestId(TESTIDS.uiGalleryOverlay(scene.slice(8)))).toBeVisible();
    if (scene.startsWith('menu-'))
      await expect(this.page.getByTestId(TESTIDS.roomMenuSheet)).toBeVisible();
    if (scene.startsWith('ranking-'))
      await expect(this.page.getByTestId(TESTIDS.uiGalleryRankingRoot)).toBeVisible();
    if (scene === 'login' || scene === 'signup')
      await expect(this.page.getByTestId(TESTIDS.loginDialog)).toBeVisible();
    if (scene === 'join') await expect(this.page.getByTestId(TESTIDS.joinRoomDialog)).toBeVisible();
    if (group === 'ui-components' && scene === 'controls') {
      const gallery = this.page.getByTestId(TESTIDS.uiGalleryRoot);
      await expect(gallery).toBeVisible();
      const tabs = await gallery.evaluate((element) =>
        [...element.querySelectorAll('[role="tab"][aria-selected="true"]')].map((tab) => {
          const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '');
          return {
            id: tab.id,
            linked: panel?.role === 'tabpanel' && panel.getAttribute('aria-labelledby') === tab.id,
          };
        }),
      );
      expect(tabs.length).toBeGreaterThan(0);
      expect(tabs.filter((tab) => !tab.linked)).toEqual([]);
    }
    await this.page.evaluate(async () => {
      await document.fonts.ready;
    });
    await expect(root).not.toContainText(/页面不存在|页面遇到问题|此页面尚未接入|未登记的离线请求/);
  }
  async audit() {
    const { violations } = await new AxeBuilder({ page: this.page })
      .withRules([
        'button-name',
        'image-alt',
        'label',
        'link-name',
        'aria-valid-attr',
        'aria-valid-attr-value',
      ])
      .analyze();
    return violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }));
  }
  async openRoom(game: string, phase: string, viewer: string) {
    const query = new URLSearchParams({ game, phase, viewer, page: 'room' });
    await gotoWithRetry(this.page, `${this.origin}/preview/?${query}`);
    await expect(this.active.getByTestId(TESTIDS.roomScreenRoot)).toBeVisible({
      timeout: FIRST_LOAD_TIMEOUT_MS,
    });
  }
  async switchTo(viewer: string) {
    await this.page.getByTestId(TESTIDS.playgroundViewer).click();
    await this.page.getByTestId(TESTIDS.selectOption(TESTIDS.playgroundViewer, viewer)).click();
    await expect(this.page.getByTestId(TESTIDS.playgroundFrame)).toHaveAttribute(
      'src',
      new RegExp(`viewer=${viewer}&`),
    );
    await expect(this.active.getByTestId(TESTIDS.roomScreenRoot)).toBeVisible();
  }
}
