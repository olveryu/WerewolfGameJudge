import { colorCustomProperties, moreContrastCustomProperties } from './colors';
import { pressCustomProperties } from './pressColors';

/**
 * Every colour custom property the app publishes on `:root`: the palette (theme/colors.ts) and the
 * pressed looks derived from it (theme/pressColors.ts). Stylelint reads the same set.
 */
export function publishedColorProperties(): Record<string, string> {
  return { ...colorCustomProperties(), ...pressCustomProperties() };
}

function declarations(properties: Readonly<Record<string, string>>): string {
  return Object.entries(properties)
    .map(([name, value]) => `${name}: ${value};`)
    .join(' ');
}

/**
 * The colour stylesheet: every published colour on `:root`, then the `prefers-contrast: more`
 * overrides, which follow it and so win wherever they name a property.
 */
export function colorTokenSheet(): string {
  return `:root { ${declarations(publishedColorProperties())} } @media (prefers-contrast: more) { :root { ${declarations(moreContrastCustomProperties())} } }`;
}

/**
 * Publishes the colours on the document as one adopted stylesheet (not inline styles on the root,
 * which no media query could override): `colorTokenSheet`.
 */
export function applyColorTokens(document: Document): void {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(colorTokenSheet());
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}
