import { readWindowSize } from '@/theme/windowClass';

function visibleImages(): HTMLImageElement[] {
  const { width, height } = readWindowSize();
  return [...document.images].filter((image) => {
    // A closed disclosure can report in-window boxes without starting its lazy images.
    if (image.closest('#boot-splash') || !image.checkVisibility()) return false;
    const box = image.getBoundingClientRect();
    return (
      box.width > 0 &&
      box.height > 0 &&
      box.bottom > 0 &&
      box.top < height &&
      box.right > 0 &&
      box.left < width
    );
  });
}

function isPending(root: HTMLElement): boolean {
  // A direct room link may need a login gesture before its loading screen can go away.
  const needsInput = document.querySelector('dialog[open], [role="dialog"]') !== null;
  return (
    !root.childElementCount || (!needsInput && root.querySelector('[data-boot-pending]') !== null)
  );
}

/** Wait for the committed screen, not router initialization or a transient system check. */
export async function prepareFirstScreen(root: HTMLElement): Promise<void> {
  const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const started = performance.now();
  while (true) {
    await frame();
    if (isPending(root)) {
      if (performance.now() - started >= 3000)
        throw new Error('Route still pending; showing recovery UI');
      continue;
    }
    const images = new Map(visibleImages().map((image) => [image, image.currentSrc || image.src]));
    // Layout above discovers the actual glyph ranges used by this route.
    const fonts = [...document.fonts].filter((face) => face.status !== 'unloaded');
    await Promise.all([
      document.fonts.ready,
      ...fonts.map((face) => face.loaded),
      ...Array.from(images, async ([image, source]) => {
        try {
          await image.decode();
        } catch (error) {
          if (image.isConnected && (image.currentSrc || image.src) === source) throw error;
        }
      }),
    ]);
    // Session resolution can replace the route or a responsive image while it decodes.
    if (
      !isPending(root) &&
      visibleImages().every((image) => images.get(image) === (image.currentSrc || image.src)) &&
      document.fonts.status !== 'loading'
    )
      return;
  }
}
