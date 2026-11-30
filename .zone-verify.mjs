// Temporary verification script; deleted after the run.
import { chromium } from '@playwright/test';

const outDir = process.argv[2];
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message.split('\n')[0]));
await page.goto('http://localhost:5188/preview/');
await page.locator('#preview-game').selectOption('secrethitler');
const phases = await page.locator('#preview-phase option').evaluateAll((nodes) =>
  nodes.map((node) => ({ id: node.value, label: node.textContent })),
);
for (const phase of phases) {
  for (const viewer of ['0', '1']) {
    const before = errors.length;
    await page.goto(
      `http://localhost:5188/preview/?embedded=1&game=secrethitler&phase=${phase.id}&viewer=${viewer}&page=room`,
    );
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(700);
    const zone = page.getByTestId('room-action-zone');
    const zoneText = (await zone.count()) === 0 ? '(无行动区)' : (await zone.innerText()).replace(/\n+/g, ' | ');
    const header = await page
      .locator('.room-header-side[data-side="trailing"] button')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label') ?? node.textContent.trim()));
    const status = await page.getByTestId('room-board-status').innerText().catch(() => '');
    console.log(
      `${phase.label}/${viewer === '0' ? '房主' : '2号'}: 页眉[${header.join(',')}] 行动区: ${zoneText.slice(0, 90)}${errors.length > before ? ` ERR ${errors.at(-1)}` : ''}`,
    );
    void status;
    await page.screenshot({ path: `${outDir}/sh-${phase.id}-${viewer}.png` });
  }
}
console.log(`pageErrors=${errors.length}`);
await browser.close();
