import { reactionArtColors as palette } from '@/theme/colors';
import { DRAWING_REACTION_TIMING } from '@/theme/motion';

import type { DrawingReaction } from '../model/drawingReactions';

export interface DrawingReactionMessage {
  readonly kind: DrawingReaction;
  readonly sender: string;
}

const { flight: FLIGHT_MS, impact: IMPACT_MS } = DRAWING_REACTION_TIMING;
export const REACTION_DURATION_MS = FLIGHT_MS + IMPACT_MS;

const trajectories = {
  flower: { start: 1 / 6, x: 0.24, y: 0.32, bend: 56, spin: 68, trail: palette.petalParticleLight },
  egg: { start: 0.5, x: 0.75, y: 0.62, bend: -52, spin: 320, trail: palette.yolkParticle },
  tomato: {
    start: 5 / 6,
    x: 0.28,
    y: 0.68,
    bend: -70,
    spin: -258,
    trail: palette.tomatoSplatLight,
  },
} as const;

interface ReactionParticle {
  readonly index: number;
  readonly velocityX: number;
  readonly velocityY: number;
  readonly radius: number;
  readonly spin: number;
}

export interface DrawingReactionAnimation extends DrawingReactionMessage {
  readonly image: HTMLImageElement;
  readonly startedAt: number;
  readonly particles: readonly ReactionParticle[];
}

function ellipse(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radiusX: number,
  radiusY: number,
  color: string,
  rotation = 0,
): void {
  context.beginPath();
  context.ellipse(x, y, radiusX, radiusY, rotation, 0, Math.PI * 2);
  context.fillStyle = color;
  context.fill();
}

function paintGift(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  size: number,
  rotation = 0,
): void {
  context.save();
  context.translate(x, y);
  context.rotate(rotation);
  const scale = size / Math.max(image.naturalWidth, image.naturalHeight);
  context.scale(scale, scale);
  context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
  context.restore();
}

function paintImpact(
  context: CanvasRenderingContext2D,
  animation: DrawingReactionAnimation,
  age: number,
): void {
  const { kind, particles } = animation;
  const bloom = Math.min(1, age / 160);
  const fade = Math.max(0, Math.min(1, (IMPACT_MS - age) / 320));
  context.save();
  context.globalAlpha = fade;
  if (kind === 'flower') {
    for (let index = 0; index < 9; index += 1) {
      const angle = (index * Math.PI * 2) / 9;
      const x = Math.cos(angle) * 46 * bloom;
      const y = Math.sin(angle) * 46 * bloom;
      ellipse(context, x, y, 2, 8, palette.yolkParticle);
      ellipse(context, x, y, 6, 2, palette.yolkParticle);
    }
    paintGift(context, animation.image, 0, 0, 78 * bloom, -0.23 + age * 0.0004);
  } else {
    context.save();
    context.scale(bloom, bloom);
    const stain = kind === 'tomato' ? palette.tomatoSplatLight : palette.white;
    for (const outer of [true, false]) {
      const ink = outer ? (kind === 'tomato' ? palette.tomatoStain : palette.shellParticle) : stain;
      for (let lobe = 0; lobe < 11; lobe += 1) {
        const angle = (lobe / 11) * Math.PI * 2;
        const radius = 21 + ((lobe * 7) % 13) + (outer ? 4 : 0);
        ellipse(context, Math.cos(angle) * radius, Math.sin(angle) * radius * 0.72, 15, 15, ink);
      }
    }
    ellipse(context, 0, 0, 29, 29, stain);
    if (kind === 'egg') {
      ellipse(context, 0, 3, 21, 18, palette.yolkParticle);
      ellipse(context, 0, 0, 20, 17, palette.yolk);
      ellipse(context, -6, -6, 7, 3, palette.yolkLight, -0.5);
    } else {
      for (let seed = 0; seed < 11; seed += 1) {
        const angle = (seed * Math.PI * 2) / 11;
        ellipse(context, Math.cos(angle) * 27, Math.sin(angle) * 18, 2, 3, palette.tomatoSeed);
      }
      context.fillStyle = palette.tomatoLeaf;
      context.beginPath();
      context.moveTo(-16, -6);
      for (const [x, y] of [
        [-3, -7],
        [3, -23],
        [6, -8],
        [24, -14],
        [10, -2],
        [20, 7],
        [2, 3],
        [-9, 15],
        [-7, 1],
      ] as const)
        context.lineTo(x, y);
      context.closePath();
      context.fill();
    }
    context.restore();
  }
  const seconds = age / 1000;
  const spread = 1 - Math.exp(-seconds * 7);
  for (const particle of particles) {
    const x = particle.velocityX * spread;
    const y = particle.velocityY * spread + 58 * seconds * seconds;
    context.globalAlpha = fade * Math.max(0, 1 - age / (kind === 'flower' ? 1700 : 1100));
    if (kind === 'egg' && particle.index % 3 === 0) {
      context.save();
      context.translate(x, y);
      context.rotate(seconds * particle.spin);
      context.fillStyle = palette.shellParticle;
      context.beginPath();
      context.moveTo(-7, -5);
      context.lineTo(7, -3);
      context.lineTo(2, 8);
      context.closePath();
      context.fill();
      context.restore();
    } else {
      const color =
        kind === 'tomato'
          ? palette.tomatoStain
          : kind === 'egg'
            ? palette.yolkParticle
            : particle.index % 2
              ? palette.petalParticleLight
              : palette.petalParticle;
      ellipse(
        context,
        x,
        y,
        particle.radius,
        kind === 'flower' ? particle.radius * 0.55 : particle.radius,
        color,
        seconds * particle.spin,
      );
    }
  }
  context.restore();
}

/** Paints the arc and spin before a splat, cracked egg or flower bloom. */
export function paintDrawingReaction(
  context: CanvasRenderingContext2D,
  animation: DrawingReactionAnimation,
  elapsed: number,
  width: number,
  height: number,
  reducedMotion: boolean,
): void {
  const { kind } = animation;
  const path = trajectories[kind];
  const targetX = width * path.x;
  const targetY = height * path.y;
  if (reducedMotion) {
    paintGift(context, animation.image, targetX, targetY, Math.min(96, width, height));
  } else if (elapsed < FLIGHT_MS) {
    const progress = elapsed / FLIGHT_MS;
    const startX = width * path.start;
    for (let index = 10; index >= 0; index -= 1) {
      const t = progress - index * 0.029;
      if (t < 0) continue;
      const arc = Math.sin(t * Math.PI);
      const x = startX + (targetX - startX) * t + path.bend * arc;
      const y = height + (targetY - height) * t - Math.min(90, height * 0.35) * arc;
      if (index === 0) {
        paintGift(context, animation.image, x, y, 48 + 26 * arc, (t * path.spin * Math.PI) / 180);
      } else {
        const radius = (11 - index) * 0.8;
        ellipse(context, x + Math.sin(index * 3) * 6, y, radius, radius, path.trail);
      }
    }
  } else {
    context.save();
    context.translate(targetX, targetY);
    paintImpact(context, animation, elapsed - FLIGHT_MS);
    context.restore();
  }
}
