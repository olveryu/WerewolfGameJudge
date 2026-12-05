/**
 * The pack's falling bits (ash instead of the reference's confetti): a few slow ash
 * flakes and embers when the bag opens, and skin shreds and dust from the tear's tip as it runs.
 * Each is one absolutely placed element animated on transform and opacity only, removed when its
 * animation ends; sizes and colours go through custom properties read by `PackReveal.css`.
 */
import { PACK_EASE_ASH, PACK_EASE_SHRED } from './packEasing';

const ASH_COUNT = 18;
const ASH_COLORS = 4;

function spawn(host: HTMLElement, className: string): HTMLElement {
  const piece = document.createElement('i');
  piece.className = className;
  host.append(piece);
  return piece;
}

function removeWhenDone(animation: Animation, piece: HTMLElement): Animation {
  animation.finished.then(
    () => piece.remove(),
    // Cancelled with the dialog: the piece leaves with its host.
    () => piece.remove(),
  );
  return animation;
}

/** Ash and embers burst up from the bag's mouth and drift down; every fourth is an ember. */
export function scatterAsh(host: HTMLElement, delay: number): Animation[] {
  const animations: Animation[] = [];
  for (let index = 0; index < ASH_COUNT; index++) {
    const ember = index % 4 === 0;
    const size = 4 + Math.random() * 5;
    const piece = spawn(host, ember ? 'pack-ash pack-ash-ember' : 'pack-ash');
    piece.style.setProperty('--ash-color', `var(--gacha-pack-ash-${(index % ASH_COLORS) + 1})`);
    piece.style.setProperty('--ash-width', ember ? '3' : size.toFixed(1));
    piece.style.setProperty('--ash-height', ember ? '3' : (size * 0.65).toFixed(1));
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.8;
    const speed = 120 + Math.random() * 180;
    const x = Math.cos(angle) * speed;
    const y = Math.sin(angle) * speed;
    const animation = piece.animate(
      [
        { opacity: 0, transform: 'translate(-50%, 0) rotate(0deg)' },
        {
          opacity: ember ? 1 : 0.85,
          transform: `translate(${x * 0.4}px, ${y * 0.4}px) rotate(${Math.random() * 120}deg)`,
          offset: 0.15,
        },
        {
          opacity: ember ? 0.9 : 0.7,
          transform: `translate(${x}px, ${y}px) rotate(${Math.random() * 300}deg)`,
          offset: 0.55,
        },
        {
          opacity: 0,
          transform: `translate(${x + (Math.random() - 0.5) * 80}px, ${y + 220}px) rotate(${Math.random() * 540}deg)`,
        },
      ],
      {
        duration: 2200 + Math.random() * 900,
        delay,
        easing: PACK_EASE_ASH,
        fill: 'both',
      },
    );
    animations.push(removeWhenDone(animation, piece));
  }
  return animations;
}

/** Two bits fall from the tear's tip at (`x`, `y`) in `host`'s px: a skin shred and some dust. */
export function dropShreds(host: HTMLElement, x: number, y: number, count: number): void {
  for (let index = 0; index < count; index++) {
    const skin = index % 3 !== 2;
    const piece = spawn(host, skin ? 'pack-shred' : 'pack-shred pack-shred-dust');
    piece.style.setProperty('--shred-width', (skin ? 4 + Math.random() * 6 : 2.5).toFixed(1));
    piece.style.setProperty('--shred-height', (skin ? 2 + Math.random() * 3 : 2.5).toFixed(1));
    const x0 = x + (Math.random() - 0.5) * 6;
    const dx = (Math.random() - 0.3) * 50;
    const up = 10 + Math.random() * 22;
    removeWhenDone(
      piece.animate(
        [
          { opacity: 1, transform: `translate(${x0}px, ${y}px) rotate(0deg)` },
          {
            opacity: 1,
            transform: `translate(${x0 + dx * 0.4}px, ${y - up}px) rotate(${Math.random() * 200}deg)`,
            offset: 0.3,
          },
          {
            opacity: 0,
            transform: `translate(${x0 + dx}px, ${y + 70 + Math.random() * 60}px) rotate(${Math.random() * 520}deg)`,
          },
        ],
        { duration: 900 + Math.random() * 500, easing: PACK_EASE_SHRED, fill: 'both' },
      ),
      piece,
    );
  }
}
