import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { z } from 'zod';

import { TESTIDS } from '../../packages/web/src/testids';
import type { PlaygroundScene } from '../pages/PlaygroundPage';
import { expectPageArtDecoded } from '../visual/avatarShapeProbe';
import { expectWholeTermsUnbroken, settleFiniteAnimations } from '../visual/capture';
import { probeTargets } from './reachability';

interface Finding {
  rule: string;
  target: string;
  actual: string;
  expected: string;
}

/** Measure rendered surfaces, not decorative children or intentionally scrollable lists. */
function measureMobile(ids: readonly string[]) {
  const failures: Finding[] = [];
  const warnings: Finding[] = [];
  const root = document.documentElement;
  if (root.scrollWidth > root.clientWidth + 1)
    failures.push({
      rule: 'horizontal-overflow',
      target: 'document',
      actual: `${root.scrollWidth}px`,
      expected: `≤ ${root.clientWidth}px`,
    });
  const visible = (node: HTMLElement) =>
    !node.closest('[inert],[aria-hidden="true"]') &&
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  for (const host of document.querySelectorAll<HTMLElement>(
    '[role="dialog"],[role="alertdialog"],main',
  )) {
    if (!visible(host)) continue;
    const style = getComputedStyle(host);
    if (['hidden', 'clip'].includes(style.overflowY) && host.scrollHeight > host.clientHeight + 1) {
      for (const action of host.querySelectorAll<HTMLElement>('button:enabled')) {
        if (!visible(action)) continue;
        const bounds = host.getBoundingClientRect();
        const button = action.getBoundingClientRect();
        if (button.top < bounds.bottom && button.bottom > bounds.top) continue;
        let scrollable = false;
        for (
          let parent = action.parentElement;
          parent && parent !== host;
          parent = parent.parentElement
        ) {
          if (
            /auto|scroll/.test(getComputedStyle(parent).overflowY) &&
            parent.scrollHeight > parent.clientHeight
          )
            scrollable = true;
        }
        if (!scrollable)
          failures.push({
            rule: 'unreachable-action',
            target: action.dataset.testid ?? action.className,
            actual: `${button.top}..${button.bottom}`,
            expected: `inside ${bounds.top}..${bounds.bottom} or scrollable`,
          });
      }
    }
  }
  for (const surface of document.querySelectorAll<HTMLElement>(
    '[role="dialog"],[role="alertdialog"]',
  )) {
    if (!visible(surface)) continue;
    const box = surface.getBoundingClientRect();
    // Expandable sheets reserve the translated part as padding at the resting snap point.
    const style = getComputedStyle(surface);
    const offset =
      surface.dataset.height === 'expandable' && surface.dataset.placement === 'bottom'
        ? Math.min(
            parseFloat(style.paddingBottom),
            parseFloat(style.getPropertyValue('--drawer-snap-point-offset-y') || '0'),
          )
        : 0;
    if (
      box.left < -1 ||
      box.right > innerWidth + 1 ||
      box.top < -1 ||
      box.top >= innerHeight ||
      box.bottom - offset > innerHeight + 1
    )
      failures.push({
        rule: 'dialog-bounds',
        target: surface.dataset.testid ?? surface.className,
        actual: `${box.x},${box.y} ${box.width}×${box.height}`,
        expected: `inside ${innerWidth}×${innerHeight}`,
      });
  }
  const controls = [
    ...document.querySelectorAll<HTMLElement>(
      'button:enabled,a[href],input:not([type="hidden"]):enabled,textarea:enabled',
    ),
  ]
    .filter(visible)
    .map((node) => ({ node, box: node.getBoundingClientRect() }))
    .filter(
      ({ box }) =>
        box.width > 1 &&
        box.height > 1 &&
        box.bottom > 0 &&
        box.right > 0 &&
        box.top < innerHeight &&
        box.left < innerWidth,
    );
  for (const { node, box } of controls) {
    const target = node.dataset.testid || node.classList[0] || node.tagName;
    const primary = node.dataset.variant === 'primary' || node.dataset.variant === 'stage-primary';
    const critical = ids.includes(target);
    const centerX = box.left + box.width / 2;
    const centerY = box.top + box.height / 2;
    const hit = document.elementFromPoint(centerX, centerY);
    if (
      critical &&
      !node.contains(hit) &&
      !node.closest('[aria-disabled="true"]') &&
      (node.closest('[aria-modal="true"]') || !document.querySelector('[aria-modal="true"]')) &&
      centerY >= 0 &&
      centerY < innerHeight
    ) {
      failures.push({
        rule: 'blocked-action',
        target,
        actual: hit?.tagName ?? 'outside',
        expected: 'unobstructed centre',
      });
    }
    if (!node.contains(hit)) continue;
    if ((critical || primary) && node.matches('button,a') && node.innerText.trim()) {
      // A brush stroke can overflow the button by design. Measure only rendered label lines.
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        const parent = text.parentElement;
        if (
          !text.textContent?.trim() ||
          !parent ||
          !visible(parent) ||
          getComputedStyle(parent).textOverflow === 'ellipsis'
        )
          continue;
        range.selectNodeContents(text);
        const outside = [...range.getClientRects()].find(
          (line) =>
            line.width > 0 &&
            (line.left < box.left - 1 ||
              line.right > box.right + 1 ||
              line.top < box.top - 1 ||
              line.bottom > box.bottom + 1),
        );
        if (outside) {
          failures.push({
            rule: 'action-content',
            target,
            actual: `${outside.x},${outside.y} ${outside.width}×${outside.height}`,
            expected: `inside ${box.x},${box.y} ${box.width}×${box.height}`,
          });
          break;
        }
      }
    }
    const min = 44;
    if (!critical && !primary && Math.min(box.width, box.height) < min) {
      const close = controls.some(
        (other) =>
          other.node !== node &&
          !node.contains(other.node) &&
          !other.node.contains(node) &&
          Math.hypot(
            Math.max(0, other.box.left - box.right, box.left - other.box.right),
            Math.max(0, other.box.top - box.bottom, box.top - other.box.bottom),
          ) < 8,
      );
      if (close)
        warnings.push({
          rule: 'touch-size',
          target,
          actual: `${Math.round(box.width)}×${Math.round(box.height)}`,
          expected: `${min}×${min} hit area (verify extended target)`,
        });
    }
    const font = parseFloat(getComputedStyle(node).fontSize);
    if (node.innerText.trim() && font < 12)
      warnings.push({ rule: 'small-label', target, actual: `${font}px`, expected: '≥ 12px' });
  }
  return { failures, warnings };
}

/** Keep advisory fingerprints independent of transient dimensions, generated IDs and copy. */
export class MobileQuality {
  private readonly warnings = new Map<string, Set<string>>();
  private readonly failures = new Map<string, Set<string>>();
  private readonly samples = new Map<string, Finding>();
  private readonly defaultActions = new Map<string, string[]>();

  async check(page: Page, entry: PlaygroundScene, scale = 100) {
    await expectPageArtDecoded(page, false);
    await settleFiniteAnimations(page);
    await expectWholeTermsUnbroken(page);
    const ids: string[] = [
      TESTIDS.homeCreateRoomButton,
      TESTIDS.homeEnterRoomButton,
      TESTIDS.storyRelayReady,
      TESTIDS.roomActionZoneConfirm,
      TESTIDS.roomActionZoneCancel,
      TESTIDS.sheriffOpenVoteButton,
    ];
    const result = await page.evaluate(measureMobile, ids);
    const actions = await page.evaluateHandle(
      (critical) =>
        [...document.querySelectorAll<HTMLElement>('button:enabled,a[href]')].filter(
          (node) =>
            (critical.includes(node.dataset.testid ?? '') ||
              ['primary', 'stage-primary'].includes(node.dataset.variant ?? '')) &&
            !node.closest('[inert],[aria-hidden="true"],[aria-disabled="true"]') &&
            node.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
        ),
      ids,
    );
    const active = await actions.evaluate((nodes) =>
      nodes.map((node) => node.dataset.testid ?? node.innerText),
    );
    const blocked = await actions.evaluate(probeTargets, true);
    await actions.dispose();
    const viewport = page.viewportSize();
    if (!viewport) throw new Error('Mobile gate requires a fixed viewport');
    const scene = `${entry.link} ${viewport.width}×${viewport.height} ${scale}%`;
    const key = `${entry.link} ${viewport.width}×${viewport.height}`;
    if (scale === 100) this.defaultActions.set(key, active);
    else {
      const original = this.defaultActions.get(key);
      if (!original) throw new Error(`Missing default-text sample: ${key}`);
      for (const action of original) {
        if (!active.includes(action)) blocked.push(`${action}: missing after enlargement`);
      }
    }
    for (const problem of blocked) {
      result.failures.push({
        rule: 'action-reachability',
        target: problem,
        actual: problem,
        expected: 'focusable and unobstructed 44px target',
      });
    }
    if (viewport.width === 390 && scale === 100) {
      const { violations } = await new AxeBuilder({ page })
        .withRules(['color-contrast', 'target-size'])
        .analyze();
      for (const violation of violations)
        for (const node of violation.nodes) {
          result.warnings.push({
            rule: violation.id,
            target: node.target.join(' ').replace(/_r_\w+_/g, '_id_'),
            actual: node.failureSummary ?? node.html,
            expected: violation.help,
          });
        }
    }
    if (scale > 100) {
      const advisory = result.failures.filter(({ rule }) =>
        ['horizontal-overflow', 'dialog-bounds'].includes(rule),
      );
      result.warnings.push(...advisory);
      result.failures = result.failures.filter((issue) => !advisory.includes(issue));
    }
    for (const [issues, groups] of [
      [result.failures, this.failures],
      [result.warnings, this.warnings],
    ] as const) {
      for (const issue of issues) {
        const key = `${issue.rule}: ${issue.target}`;
        const affected = groups.get(key) ?? new Set<string>();
        affected.add(scene);
        groups.set(key, affected);
        if (!this.samples.has(key)) this.samples.set(key, issue);
      }
    }
    return result.failures.length;
  }

  /** Persist only advisory signatures between successful runs, never suppress hard failures. */
  async report(info: TestInfo) {
    const cache = '.mobile-quality.json';
    const previous = new Set(
      existsSync(cache) ? z.array(z.string()).parse(JSON.parse(readFileSync(cache, 'utf8'))) : [],
    );
    const describe = (groups: Map<string, Set<string>>) =>
      [...groups].map(([key, scenes]) => ({
        key,
        sample: this.samples.get(key),
        scenes: [...scenes],
      }));
    const failures = describe(this.failures);
    const warnings = describe(this.warnings).filter((item) => !previous.has(item.key));
    await info.attach('mobile-quality.json', {
      contentType: 'application/json',
      body: JSON.stringify({ failures, warnings, totalWarningGroups: this.warnings.size }, null, 2),
    });
    if (warnings.length)
      info.annotations.push({
        type: 'Mobile UI',
        description: `${warnings.length} new advisory groups; see mobile-quality.json`,
      });
    if (failures.length)
      throw new Error(
        failures
          .map(
            ({ key, sample, scenes }) =>
              `${key} (${scenes.length}) ${sample?.actual} expected ${sample?.expected}: ${scenes[0]}`,
          )
          .join('\n'),
      );
    if (process.env.CI) writeFileSync(cache, JSON.stringify([...this.warnings.keys()].sort()));
  }
}
