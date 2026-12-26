import type { Page } from '@playwright/test';

import { expect } from '../fixtures/app.fixture';
import { AVATAR_SETTLE_TIMEOUT_MS } from '../helpers/budgets';

/**
 * Render probe for the one avatar shape (config/avatarShape.ts, UI drift lock P9).
 *
 * The lint rules hold the ordinary ways of writing an avatar's shape; this measures what the page
 * actually renders, so a shape set some other way (a host named without `avatar`, an outer
 * wrapper's rounded clip, a rule of higher specificity) still fails. For every rendered avatar:
 * - its own corner radius is `--avatar-corner-ratio` × its side;
 * - no ancestor clips it with `clip-path` or a mask, and no ancestor's rounded overflow clip cuts
 *   into its corners (a box concentric with the avatar, as `avatar-concentric` draws, cuts nothing).
 * Radii are the used values: `calc()` and percentages resolved against the box, the CSS overlap
 * scaling applied, and an overflow clip measured on the padding box with its inner radius.
 * An avatar inside a seat entrance is measured once the entrance rests (identity transform, no
 * wipe, full opacity); mid-motion frames are the scene's, not the shape's.
 *
 * App-page screenshots show every avatar; only the fallback's id-seeded tint is pinned
 * (app-page-screenshot.css). Avatars are captured once their artwork (image avatars and the
 * fallback's mask image) has decoded (`expectPageArtDecoded`), with the page's other images.
 */

/** Sub-pixel rounding allowed between the expected and the rendered geometry, in CSS pixels. */
const TOLERANCE_PX = 0.5;

interface AvatarShapeViolation {
  readonly avatar: string;
  readonly problem: string;
}

interface AvatarShapeReport {
  readonly count: number;
  readonly violations: readonly AvatarShapeViolation[];
}

async function measureAvatarShapes(page: Page): Promise<AvatarShapeReport> {
  return page.evaluate((tolerance) => {
    const ratioText = getComputedStyle(document.documentElement)
      .getPropertyValue('--avatar-corner-ratio')
      .trim();
    const ratio = Number(ratioText);
    if (ratioText === '' || !Number.isFinite(ratio)) {
      throw new Error(`--avatar-corner-ratio is not published (read "${ratioText}")`);
    }
    const describe = (element: Element): string => {
      const classes = [...element.classList].join('.');
      return `${element.tagName.toLowerCase()}${classes === '' ? '' : `.${classes}`}`;
    };
    const path = (element: Element): string => {
      const parts: string[] = [];
      for (
        let node: Element | null = element;
        node && parts.length < 4;
        node = node.parentElement
      ) {
        parts.unshift(describe(node));
      }
      return parts.join(' > ');
    };
    const px = (value: string): number => Number.parseFloat(value) || 0;
    /** Resolves a computed length (px, %, or calc() of both) against a reference length. */
    const resolve = (value: string, reference: number): number => {
      if (/^-?[\d.]+px$/.test(value)) return px(value);
      const meter = document.createElement('div');
      meter.style.cssText = `position:absolute;visibility:hidden;width:${reference}px;height:0`;
      const inner = document.createElement('div');
      inner.style.width = value;
      meter.append(inner);
      document.body.append(meter);
      const used = inner.getBoundingClientRect().width;
      meter.remove();
      return used;
    };
    /**
     * Used corner radius in px of a box (horizontal radius of the top-left corner; the boxes are
     * square or round all four corners alike), with the CSS overlap scaling: radii never exceed
     * half the box's side.
     */
    const cornerOf = (style: CSSStyleDeclaration, width: number, height: number): number => {
      const value = style.borderTopLeftRadius.split(' ')[0] ?? '0px';
      return Math.min(resolve(value, width), width / 2, height / 2);
    };
    const atRest = (element: Element): boolean => {
      const pose = element.closest('[data-entrance-pose]');
      if (pose === null) return true;
      const poseStyle = getComputedStyle(pose);
      return (
        poseStyle.transform === 'none' &&
        poseStyle.clipPath === 'none' &&
        Number(poseStyle.opacity) === 1
      );
    };
    const violations: { avatar: string; problem: string }[] = [];
    const avatars = [...document.querySelectorAll('.avatar')].filter((element) => {
      const box = element.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && atRest(element);
    });
    for (const avatar of avatars) {
      const name = path(avatar);
      const box = avatar.getBoundingClientRect();
      const style = getComputedStyle(avatar);
      const radius = cornerOf(style, box.width, box.height);
      const expected = ratio * box.width;
      if (Math.abs(radius - expected) > tolerance) {
        violations.push({
          avatar: name,
          problem: `corner ${radius.toFixed(2)}px, expected ${expected.toFixed(2)}px (ratio ${ratio} of ${box.width.toFixed(2)}px)`,
        });
      }
      // The avatar's corner curve at 45°, one point per corner.
      const inset = radius * (1 - Math.SQRT1_2);
      const corners = [
        { x: box.left + inset, y: box.top + inset, sx: 1, sy: 1 },
        { x: box.right - inset, y: box.top + inset, sx: -1, sy: 1 },
        { x: box.left + inset, y: box.bottom - inset, sx: 1, sy: -1 },
        { x: box.right - inset, y: box.bottom - inset, sx: -1, sy: -1 },
      ];
      for (
        let node = avatar.parentElement;
        node && node !== document.body;
        node = node.parentElement
      ) {
        const nodeStyle = getComputedStyle(node);
        if (nodeStyle.clipPath !== 'none' || nodeStyle.maskImage !== 'none') {
          violations.push({
            avatar: name,
            problem: `${path(node)} clips it with clip-path or mask`,
          });
          continue;
        }
        const clips = nodeStyle.overflowX !== 'visible' || nodeStyle.overflowY !== 'visible';
        if (!clips) continue;
        // An overflow clip cuts along the padding box, whose corners are the border radius less
        // the border width.
        const outer = node.getBoundingClientRect();
        const borderTop = px(nodeStyle.borderTopWidth);
        const borderRight = px(nodeStyle.borderRightWidth);
        const borderBottom = px(nodeStyle.borderBottomWidth);
        const borderLeft = px(nodeStyle.borderLeftWidth);
        const frame = {
          left: outer.left + borderLeft,
          right: outer.right - borderRight,
          top: outer.top + borderTop,
          bottom: outer.bottom - borderBottom,
        };
        const frameRadius = Math.max(
          0,
          cornerOf(nodeStyle, outer.width, outer.height) - Math.max(borderLeft, borderTop),
        );
        if (frameRadius <= tolerance) continue;
        const cut = corners.some(({ x, y, sx, sy }) => {
          const cx = sx === 1 ? frame.left + frameRadius : frame.right - frameRadius;
          const cy = sy === 1 ? frame.top + frameRadius : frame.bottom - frameRadius;
          const inQuadrant = (x - cx) * sx < 0 && (y - cy) * sy < 0;
          return inQuadrant && Math.hypot(x - cx, y - cy) > frameRadius + tolerance;
        });
        if (cut) {
          violations.push({
            avatar: name,
            problem: `${path(node)} cuts its corners (rounded ${frameRadius.toFixed(2)}px clip)`,
          });
        }
      }
    }
    return { count: avatars.length, violations };
  }, TOLERANCE_PX);
}

/**
 * Asserts every rendered avatar on the page has the one shape. `expectAvatars` fails a page that
 * should show avatars but rendered none, so the probe cannot pass by measuring nothing.
 */
export async function expectAvatarShapes(page: Page, expectAvatars: boolean): Promise<void> {
  // Like the screenshot assertion that follows, wait for the page to settle: avatars render
  // after their data arrives, so a single early measurement could see none or a moving frame.
  await expect(async () => {
    const report = await measureAvatarShapes(page);
    if (expectAvatars) {
      expect(report.count, 'avatars rendered on the page').toBeGreaterThan(0);
    }
    expect(report.violations, `avatar shape violations (${report.count} avatars measured)`).toEqual(
      [],
    );
  }).toPass({ timeout: AVATAR_SETTLE_TIMEOUT_MS });
}

/** Avatar artwork that did not decode: failed or refused request, or undecodable file. */
interface BrokenAvatarArt {
  readonly src: string;
  readonly error: string;
}

/**
 * Waits until every image on the page has loaded and decoded, so the screenshot compares the
 * artwork rather than a half-loaded frame; fails, naming the source and the error, for art that
 * finished loading without drawing or did not load within the settle timeout. Two kinds of art
 * load on their own request: every `<img>` (avatars, portraits, covers, the app icon; all CORS
 * loads from the second asset origin, so a refused CORS load fails here by name) and the
 * wolf-paw fallback's mask image (`.avatar-fallback-mark`, a separate asset drawn through
 * `mask-image`, which paints nothing until it arrives). The screenshot's own stability check
 * cannot tell still-missing art from a blank frame. A lazy image outside the viewport is left out:
 * it is not in the screenshot and does not load. `expectAvatars`, as in
 * `expectAvatarShapes`, first waits for the page to show at least one avatar, so the wait cannot
 * pass on a page whose avatars have not mounted yet. Two waits, each up to the settle timeout:
 * avatars mounted, then every artwork decoded.
 */
export async function expectPageArtDecoded(page: Page, expectAvatars: boolean): Promise<void> {
  if (expectAvatars) {
    await expect
      .poll(() => page.evaluate(() => document.querySelectorAll('.avatar').length), {
        message: 'avatars mounted on the page',
        timeout: AVATAR_SETTLE_TIMEOUT_MS,
      })
      .toBeGreaterThan(0);
  }
  // The page starts every decode and keeps the sources still pending; Node polls them. Polling
  // runs on Node's clock, so specs that freeze the page clock (`page.clock.install` + `pauseAt`,
  // e.g. the drawguess countdown) cannot stall the time limit, and a timeout reports the last
  // pending urls. `decode()` also waits for an image that is still loading.
  const art = await page.evaluateHandle(() => {
    const maskUrls = new Set<string>();
    for (const mark of document.querySelectorAll('.avatar-fallback-mark')) {
      const value = getComputedStyle(mark).maskImage;
      const match = /url\("?(.*?)"?\)/.exec(value);
      if (match === null || match[1] === undefined) {
        throw new Error(`wolf-paw mark has no mask image (computed "${value}")`);
      }
      maskUrls.add(match[1]);
    }
    // A lazy image outside the viewport has not started loading and is not in the screenshot (the
    // pages scroll inside their own container); every other image is awaited.
    const inScreenshot = (image: HTMLImageElement): boolean => {
      if (image.loading !== 'lazy') return true;
      const box = image.getBoundingClientRect();
      return box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth;
    };
    const sources = [
      ...[...document.querySelectorAll<HTMLImageElement>('img')]
        .filter(inScreenshot)
        .map((image) => ({
          src: image.src,
          image,
        })),
      ...[...maskUrls].map((src) => {
        // A separate Image proves the mask asset loads and decodes under CORS, as CSS fetches it;
        // it does not prove the element has painted the mask. A mask that decodes here but is not
        // painted yet shows up as a screenshot mismatch, never as a false pass.
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.src = src;
        return { src, image };
      }),
    ];
    // Keyed by entry, not src: two avatars may share a source and must each be awaited.
    const pending = new Set(sources);
    const broken: BrokenAvatarArt[] = [];
    // WebKit can abort decode when a visible lazy portrait starts its deferred request.
    // Keep it in the same timed pending set until the request and decode both finish.
    async function decode(image: HTMLImageElement): Promise<void> {
      if (image.loading === 'lazy' && !image.complete) {
        // A box inside the viewport may still be clipped by a nested scroller or closed fold.
        // Check its asset now; a capture after scrolling must decode the rendered element.
        const intersects = await new Promise<boolean>((resolve) => {
          const observer = new IntersectionObserver(([entry]) => {
            observer.disconnect();
            resolve(entry!.intersectionRatio > 0);
          });
          observer.observe(image);
        });
        if (!intersects) {
          const asset = new Image();
          asset.crossOrigin = image.crossOrigin;
          asset.src = image.src;
          await asset.decode();
          return;
        }
        if (image.complete) return image.decode();
        await new Promise<void>((resolve, reject) => {
          const controller = new AbortController();
          const options = { signal: controller.signal };
          image.addEventListener(
            'load',
            () => {
              controller.abort();
              resolve();
            },
            options,
          );
          image.addEventListener(
            'error',
            () => {
              controller.abort();
              reject(new Error('Lazy image failed to load'));
            },
            options,
          );
        });
      }
      await image.decode();
    }
    for (const entry of sources) {
      decode(entry.image).then(
        () => pending.delete(entry),
        (error: unknown) => {
          broken.push({ src: entry.src, error: String(error) });
          pending.delete(entry);
        },
      );
    }
    return { pending, broken };
  });
  try {
    await expect
      .poll(
        async () => {
          const state = await art.evaluate(({ pending, broken }) => ({
            pending: [...pending].map(({ src }) => src),
            broken: [...broken],
          }));
          // Broken art fails at once, even while other art is still decoding: Playwright 1.65
          // awaits the poll callback outside its retry try/catch (matchers/expect.js
          // `invokePollMatcher`), so an error thrown here ends the poll. This is implementation
          // behaviour, not a documented contract; if a later release retried such errors, broken
          // art would still fail, only at the settle timeout instead of at once.
          expect(state.broken, 'page images that did not decode').toEqual([]);
          return state.pending;
        },
        {
          message: `page images still decoding after ${AVATAR_SETTLE_TIMEOUT_MS} ms`,
          timeout: AVATAR_SETTLE_TIMEOUT_MS,
        },
      )
      .toEqual([]);
  } finally {
    await art.dispose();
  }
}
