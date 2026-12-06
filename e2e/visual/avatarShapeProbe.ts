import { expect, type Page } from '@playwright/test';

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
 * fallback's mask image) has decoded (`expectAvatarArtDecoded`).
 */

/** Sub-pixel rounding allowed between the expected and the rendered geometry, in CSS pixels. */
const TOLERANCE_PX = 0.5;

/** How long the probe waits for the page's avatars to render and settle. */
const AVATAR_SETTLE_TIMEOUT_MS = 10_000;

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

declare global {
  interface Window {
    /** Sources the avatar art wait is still decoding, read by its Node-side timeout message. */
    __visualPendingAvatarArt?: Set<string>;
  }
}

/** Avatar artwork that did not decode: failed or refused request, or undecodable file. */
interface BrokenAvatarArt {
  readonly src: string;
  readonly error: string;
}

/**
 * Waits until every avatar's artwork has loaded and decoded, so the screenshot compares the
 * artwork rather than a half-loaded frame; fails, naming the source and the error, for art that
 * finished loading without drawing or did not load within the settle timeout. Two kinds of art
 * load on their own request: image avatars (portraits, uploads; `img.avatar`, eager with
 * `decoding="async"`) and the wolf-paw fallback's mask image (`.avatar-fallback-mark`, a separate
 * asset drawn through `mask-image`, which paints nothing until it arrives). The screenshot's own
 * stability check cannot tell still-missing art from a blank frame. `expectAvatars`, as in
 * `expectAvatarShapes`, first waits for the page to show at least one avatar, so the wait cannot
 * pass on a page whose avatars have not mounted yet.
 */
export async function expectAvatarArtDecoded(page: Page, expectAvatars: boolean): Promise<void> {
  await expect(async () => {
    const state = await page.evaluate(() => ({
      avatars: document.querySelectorAll('.avatar').length,
      loading: [...document.querySelectorAll<HTMLImageElement>('img.avatar')]
        .filter((image) => !image.complete)
        .map((image) => image.src),
    }));
    // Counts mounted avatars in any state: the art wait needs them in the DOM, not at rest
    // (the shape probe counts only measurable, resting ones).
    if (expectAvatars) expect(state.avatars, 'avatars mounted on the page').toBeGreaterThan(0);
    expect(state.loading, 'avatar images still loading').toEqual([]);
  }).toPass({ timeout: AVATAR_SETTLE_TIMEOUT_MS });
  // The time limit runs in Node, not in the page: specs that freeze the page clock
  // (`page.clock.install` + `pauseAt`, e.g. the drawguess countdown) stop page timers, so a
  // page-side `setTimeout` would never fire and a stuck decode would surface only as the
  // generic test timeout without the url. The page records what is still pending so the Node
  // timeout can name it.
  const decoding = page.evaluate(async () => {
    const maskUrls = new Set<string>();
    for (const mark of document.querySelectorAll('.avatar-fallback-mark')) {
      const value = getComputedStyle(mark).maskImage;
      const match = /url\("?(.*?)"?\)/.exec(value);
      if (match === null || match[1] === undefined) {
        throw new Error(`wolf-paw mark has no mask image (computed "${value}")`);
      }
      maskUrls.add(match[1]);
    }
    const art = [
      ...[...document.querySelectorAll<HTMLImageElement>('img.avatar')].map((image) => ({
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
    const pending = new Set(art.map(({ src }) => src));
    window.__visualPendingAvatarArt = pending;
    const outcomes = await Promise.all(
      art.map(async ({ src, image }) => {
        try {
          await image.decode();
          return null;
        } catch (error) {
          return { src, error: String(error) };
        } finally {
          pending.delete(src);
        }
      }),
    );
    return outcomes.filter((outcome) => outcome !== null);
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      void page
        .evaluate(() => {
          const pending = window.__visualPendingAvatarArt;
          if (pending === undefined) throw new Error('avatar art wait never started in the page');
          return [...pending];
        })
        .then(
          (stuck) =>
            reject(
              new Error(
                `avatar artwork not decoded within ${AVATAR_SETTLE_TIMEOUT_MS} ms: ${stuck.join(', ')}`,
              ),
            ),
          reject,
        );
    }, AVATAR_SETTLE_TIMEOUT_MS);
  });
  // The race's loser is abandoned: after a timeout the page evaluate may still settle (or reject
  // when the page closes) with nobody awaiting it; its outcome is already reported by the winner.
  decoding.catch(() => undefined);
  let broken: readonly BrokenAvatarArt[];
  try {
    broken = await Promise.race([decoding, timeout]);
  } finally {
    clearTimeout(timer);
  }
  expect(broken, 'avatar artwork that did not decode').toEqual([]);
}
