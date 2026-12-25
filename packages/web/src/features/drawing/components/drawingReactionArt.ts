import { reactionArtColors as palette } from '@/theme/colors';

import type { DrawingReaction } from '../model/drawingReactions';

export interface DrawingReactionMessage {
  readonly kind: DrawingReaction;
  readonly sender: string;
}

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
  const fade = Math.max(0, Math.min(1, (2400 - age) / 650));
  context.save();
  context.globalAlpha = fade;
  if (kind === 'flower') {
    paintGift(context, animation.image, 0, 0, 138 * bloom);
  } else {
    context.save();
    context.scale(bloom, bloom);
    const stain = kind === 'tomato' ? palette.tomatoStain : palette.white;
    for (let lobe = 0; lobe < 9; lobe += 1) {
      const angle = (lobe / 9) * Math.PI * 2;
      ellipse(
        context,
        Math.cos(angle) * 23,
        Math.sin(angle) * 20,
        23 + (lobe % 3) * 5,
        16,
        stain,
        angle,
      );
    }
    ellipse(context, 0, 0, 39, 31, stain);
    if (kind === 'egg') {
      ellipse(context, 0, 1, 23, 21, palette.yolk);
      ellipse(context, -6, -6, 10, 6, palette.yolkLight, -0.5);
    } else {
      ellipse(context, -10, -9, 17, 9, palette.tomatoSplatLight, -0.5);
    }
    for (let drip = 0; drip < 3; drip += 1) {
      const length = Math.min(36, age / 50) * (1 - drip * 0.18);
      ellipse(context, drip * 18 - 18, 24 + length / 2, 3.5, 7 + length / 2, stain);
    }
    context.restore();
  }
  for (const particle of particles) {
    const seconds = age / 1000;
    const x = particle.velocityX * seconds;
    const y = particle.velocityY * seconds + 140 * seconds * seconds;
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
  const targetX = width * (kind === 'flower' ? 0.5 : kind === 'egg' ? 0.45 : 0.62);
  const targetY = height * 0.48;
  if (reducedMotion) {
    paintGift(context, animation.image, targetX, targetY, Math.min(96, width, height));
  } else if (elapsed < 650) {
    const progress = elapsed / 650;
    const startX = width * 0.16;
    const startY = height + 40;
    const x = startX + (targetX - startX) * progress;
    const y =
      startY +
      (targetY - startY) * progress -
      Math.sin(progress * Math.PI) * Math.min(100, height * 0.3);
    paintGift(context, animation.image, x, y, 52 + progress * 36, progress * 5);
  } else {
    context.save();
    context.translate(targetX, targetY);
    paintImpact(context, animation, elapsed - 650);
    context.restore();
  }
}
