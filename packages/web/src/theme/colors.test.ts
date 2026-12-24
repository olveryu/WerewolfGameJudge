import {
  colorCustomProperties,
  colors,
  moreContrastColors,
  packStageColors,
  reportColors,
  revealColors,
} from './colors';
import { applyColorTokens, colorTokenSheet } from './colorTokenSheet';
import { contrast, flatten, withAlpha } from './colorUtils';
import { PRESS_SCHEMES, pressCustomProperties, pressLook } from './pressColors';

describe('shared color contrast', () => {
  it('keeps text and primary actions readable on shared surfaces', () => {
    for (const background of [colors.background, colors.surface]) {
      for (const foreground of [
        colors.text,
        colors.textSecondary,
        colors.textMuted,
        colors.primary,
      ]) {
        expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(colors.textInverse, packStageColors.accent)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('switch boundary contrast', () => {
  it('draws every enabled switch state at 3:1 against both shared surfaces (WCAG 1.4.11)', () => {
    // Off: the field-border ring (`--field-border` is the muted text colour); on: the filled track.
    for (const background of [colors.background, colors.surface]) {
      for (const boundary of [colors.textMuted, colors.primary, colors.warning]) {
        expect(contrast(boundary, background)).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe('more-contrast edges', () => {
  it('reinforces every hairline grey to 3:1 on each shared surface and pressed face (WCAG 1.4.11)', () => {
    for (const edge of Object.values(moreContrastColors)) {
      for (const face of [colors.background, colors.surface, colors.surfaceHover]) {
        expect(contrast(edge, face)).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('keeps every filled part apart from its track, which the reinforcement leaves alone', () => {
    const reinforced = colorTokenSheet().slice(colorTokenSheet().indexOf('@media'));
    expect(reinforced).toContain('--color-border:');
    expect(reinforced).not.toContain('--color-track');
    for (const track of [colors.track, colors.trackLight]) {
      expect(contrast(colors.primary, track)).toBeGreaterThanOrEqual(3);
    }
  });

  it('publishes the palette on :root and the reinforced edges under prefers-contrast: more', () => {
    const sheet = colorTokenSheet();
    expect(sheet).toContain(`--color-border-light: ${colors.borderLight};`);
    expect(sheet).toMatch(
      new RegExp(
        String.raw`@media \(prefers-contrast: more\) \{ :root \{ --color-border: ${colors.textMuted}; --color-border-light: ${colors.textMuted}; \} \}$`,
      ),
    );
    expect(colorCustomProperties()['--color-primary-a12']).toBe(withAlpha(colors.primary, 0.12));
  });

  it('publishes the pressed looks in the same sheet, where the more-contrast overrides reach them', () => {
    // One publisher: the pressed looks sit in the sheet's :root rule ahead of the
    // `prefers-contrast: more` block, so an override named there wins (inline root styles would
    // outrank any stylesheet rule); nothing is written inline on the root.
    const before = document.adoptedStyleSheets;
    applyColorTokens(document);
    const sheet = document.adoptedStyleSheets.at(-1);
    document.adoptedStyleSheets = before;
    if (sheet === undefined) throw new Error('applyColorTokens adopted no stylesheet');
    const inline = Array.from(document.documentElement.style, (name) => name);
    expect(
      inline.filter((name) => name.startsWith('--press-') || name.startsWith('--color-')),
    ).toEqual([]);
    const [palette, moreContrast, ...rest] = Array.from(sheet.cssRules);
    expect(rest).toEqual([]);
    if (!(palette instanceof CSSStyleRule) || !(moreContrast instanceof CSSMediaRule))
      throw new Error(`unexpected colour sheet: ${colorTokenSheet()}`);
    expect(palette.selectorText).toBe(':root');
    expect(moreContrast.conditionText).toBe('(prefers-contrast: more)');
    const press = Object.entries(pressCustomProperties());
    expect(press.length).toBeGreaterThan(0);
    for (const [name, value] of press)
      expect(palette.style.getPropertyValue(name).trim(), name).toBe(value);
  });
});

describe('tinted chip text contrast', () => {
  it('reads at AA on its own 12% tint over both shared surfaces, locked hues unchanged', () => {
    expect(colors.villager).toBe('#1A9A4A');
    expect(colors.third).toBe('#B87D08');
    expect(colors.wolf).toBe('#C82828');
    expect(colors.god).toBe('#7B3FBF');
    for (const [text, hue] of [
      [colors.villagerText, colors.villager],
      [colors.thirdText, colors.third],
      [colors.wolfText, colors.wolf],
      [colors.godText, colors.god],
      [colors.warningText, colors.warning],
    ] as const) {
      for (const background of [colors.background, colors.surface]) {
        const chip = flatten(withAlpha(hue, 0.12), background);
        expect(contrast(text, chip)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('reads error text at AA on the 10% error tint the danger badge uses', () => {
    for (const background of [colors.background, colors.surface]) {
      const chip = flatten(withAlpha(colors.error, 0.1), background);
      expect(contrast(colors.errorText, chip)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('team colors', () => {
  it('keeps the named teams distinct from each other and the page ink', () => {
    const properties = colorCustomProperties();
    for (const name of [
      '--color-team-a-ink',
      '--color-team-a-paper',
      '--color-team-b-ink',
      '--color-team-b-paper',
    ]) {
      expect(properties[name]).toBeDefined();
    }
    expect(properties['--color-team-a-ink']).not.toBe(properties['--color-primary']);
    expect(properties['--color-team-a-ink']).not.toBe(properties['--color-team-b-ink']);
  });

  it('reads each team ink at AA on white, the shared surface and its own paper', () => {
    for (const [ink, paper] of [
      [colors.teamAInk, colors.teamAPaper],
      [colors.teamBInk, colors.teamBPaper],
    ] as const) {
      for (const background of [colors.surface, colors.card, paper]) {
        expect(contrast(ink, background)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps a scored mark at 3:1 against an empty mark and the card behind it (WCAG 1.4.11)', () => {
    for (const mark of [colors.successText, colors.errorText]) {
      for (const against of [colors.border, colors.surface, colors.card]) {
        expect(contrast(mark, against)).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe('room menu category contrast', () => {
  it('reads each category accent at AA on its own 12% tint over the surface', () => {
    for (const hue of [colors.categoryRound, colors.categoryHost]) {
      expect(contrast(hue, flatten(withAlpha(hue, 0.12), colors.surface))).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });

  it('keeps every tile icon at 3:1 on its own tint, at rest and pressed', () => {
    for (const hue of [
      colors.categoryRound,
      colors.categoryHost,
      colors.primary,
      colors.textMuted,
    ]) {
      for (const face of [colors.surface, colors.surfaceHover]) {
        expect(contrast(hue, flatten(withAlpha(hue, 0.12), face))).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe('identity reveal palette contrast', () => {
  it('reads its text at AA and its trophy icon at 3:1 on the ink', () => {
    for (const text of [revealColors.paper, revealColors.muted, revealColors.warnText]) {
      expect(contrast(text, revealColors.ink)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(revealColors.winIcon, revealColors.ink)).toBeGreaterThanOrEqual(3);
    expect(contrast(revealColors.paper, revealColors.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it('reads the outlined key label at AA and its edge at 3:1 on the ink', () => {
    const ink = revealColors.ink;
    for (const fill of [revealColors.keyFill, revealColors.keyFillHover]) {
      expect(contrast(revealColors.paper, flatten(fill, ink))).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(flatten(revealColors.keyEdge, ink), ink)).toBeGreaterThanOrEqual(3);
  });
});

describe('selected role chip contrast', () => {
  it('reads each faction ink at AA on its 15% tint over both shared surfaces', () => {
    for (const [text, hue] of [
      [colors.villagerText, colors.villager],
      [colors.thirdText, colors.third],
      [colors.wolfText, colors.wolf],
      [colors.godText, colors.god],
    ] as const) {
      for (const background of [colors.background, colors.surface]) {
        const chip = flatten(withAlpha(hue, 0.15), background);
        expect(contrast(text, chip)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('white text on filled marks', () => {
  it('reads at AA on the seat badges, the leader marker and the dice cup', () => {
    for (const fill of [colors.successText, colors.warningText]) {
      expect(contrast(colors.textInverse, fill)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('report palette tiers', () => {
  it('keeps the auxiliary grey at AA on the report', () => {
    expect(contrast(reportColors.textMuted, reportColors.background)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the auxiliary grey clearly apart from the secondary grey', () => {
    const secondary = contrast(reportColors.textSecondary, reportColors.background);
    const muted = contrast(reportColors.textMuted, reportColors.background);
    expect(secondary - muted).toBeGreaterThanOrEqual(2);
  });

  it('has one auxiliary grey only', () => {
    expect(reportColors).not.toHaveProperty('textFaint');
  });
});

describe('tonal key fill', () => {
  it('stays 1.2:1 apart from the secondary key fill, under AA primaryDark text in every state', () => {
    expect(contrast(colors.primaryContainer, colors.surfaceHover)).toBeGreaterThanOrEqual(1.2);
    for (const fill of [
      colors.primaryContainer,
      colors.primaryContainerHover,
      pressLook(PRESS_SCHEMES.soft).pressed,
    ]) {
      expect(contrast(colors.primaryDark, fill)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('pack stage palette contrast', () => {
  const ground = packStageColors.ground;

  it('reads the stage key label at AA and its edge at 3:1 over the ground', () => {
    for (const fill of [packStageColors.keyFill, packStageColors.keyFillHover]) {
      expect(contrast(packStageColors.keyInk, fill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(fill, ground)).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(packStageColors.text, ground)).toBeGreaterThanOrEqual(4.5);
  });

  it('draws the focus ring at 3:1 against the ground (WCAG 1.4.11)', () => {
    expect(contrast(packStageColors.focus, ground)).toBeGreaterThanOrEqual(3);
  });

  it("reads the stage's primary key label (inverse type on the primary fill) at AA", () => {
    expect(contrast(colors.textInverse, colors.primary)).toBeGreaterThanOrEqual(4.5);
  });
});
