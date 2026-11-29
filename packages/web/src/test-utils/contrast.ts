/** WCAG 2 contrast arithmetic for colour tests. */

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const [red, green, blue] = channels;
  if (red === undefined || green === undefined || blue === undefined) {
    throw new Error(`Invalid color: ${hex}`);
  }
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrast(first: string, second: string): number {
  const firstLuminance = luminance(first);
  const secondLuminance = luminance(second);
  return (
    (Math.max(firstLuminance, secondLuminance) + 0.05) /
    (Math.min(firstLuminance, secondLuminance) + 0.05)
  );
}

/** Flattens an `rgb(r g b / a%)` tint over an opaque hex background into a hex colour. */
export function flatten(tint: string, background: string): string {
  const match = /^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/.exec(tint);
  if (match === null) throw new Error(`Unexpected tint: ${tint}`);
  const alpha = Number(match[4]) / 100;
  return `#${[1, 2, 3]
    .map((index) => {
      const top = Number(match[index]);
      const bottom = Number.parseInt(background.slice(index * 2 - 1, index * 2 + 1), 16);
      return Math.round(top * alpha + bottom * (1 - alpha))
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`;
}
