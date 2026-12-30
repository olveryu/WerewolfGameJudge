/**
 * Motion durations that a script times as well as a stylesheet: the one source for each, published
 * as a CSS custom property on the document root by `applyMotionTokens` (the speed tiers and the
 * other choreography live in tokens.css). A stylesheet reads the property; the script reads the
 * constant, so the two can never drift apart.
 */

/** The dice cup's shake; the cup settles when this timer ends. */
export const DICE_CUP_SHAKE_MS = 1400;

/** Flight and the following impact on the transient drawing overlay. */
export const DRAWING_REACTION_TIMING = { flight: 460, impact: 980 } as const;

/**
 * The identity reveal's one timeline (milliseconds from the dialog opening), the same for every
 * role and every game so the rhythm gives nothing away. Published as `--identity-reveal-<name>`
 * (`floodStart` → `--identity-reveal-flood-start`); the reveal stylesheet times every keyframe
 * from these properties and writes no time of its own. Values: the approved v6 prototype.
 */
export const IDENTITY_REVEAL_TIMELINE = {
  /** The paper fades in. */
  paperIn: 300,
  /** The ink line art blooms from the centre … */
  bloomStart: 300,
  /** … until it covers the whole drawing. */
  bloom: 1700,
  /** The role name starts to fade in … */
  titleStart: 1100,
  /** … over this long; */
  titleIn: 600,
  /** it fades out this long after the ink starts closing in, */
  titleOutDelay: 100,
  /** over this long. */
  titleOut: 250,
  /** The ink closes in from the edges and becomes the backdrop. */
  floodStart: 2600,
  flood: 500,
  /** The light band sweeps down behind the card; the thin rule follows a beat later. */
  bandStart: 3000,
  band: 450,
  bandRuleDelay: 100,
  /** The deck the card is dealt from shows and leaves. */
  deck: 1200,
  /** The card is dealt in face down … */
  dealStart: 3150,
  deal: 550,
  /** … and flipped open. */
  flipStart: 3750,
  flip: 500,
  /** The name plate lands on the card; one glint crosses it a beat later. */
  plate: 4250,
  glintDelay: 100,
  glint: 450,
  /** The left column's lines slide in one after another … */
  info: 4300,
  infoStagger: 70,
  /** … then the skill box sections, after this delay, one after another; */
  sectionsDelay: 300,
  sectionStagger: 90,
  /** the "scroll for more" hint after this delay. */
  hintDelay: 500,
  /** The confirm key shows and becomes pressable: no way to close the reveal before this. */
  confirmEnabled: 5000,
} as const satisfies Record<string, number>;

function toKebabCase(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/** Publishes the script-timed durations above as custom properties on the root. */
export function applyMotionTokens(root: HTMLElement): void {
  root.style.setProperty('--duration-dice-cup-shake', `${DICE_CUP_SHAKE_MS}ms`);
  for (const [name, ms] of Object.entries(IDENTITY_REVEAL_TIMELINE)) {
    root.style.setProperty(`--identity-reveal-${toKebabCase(name)}`, `${ms}ms`);
  }
}
