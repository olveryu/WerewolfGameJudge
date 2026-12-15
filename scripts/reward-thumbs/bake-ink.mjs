/** Bake or verify the ink collection's static card art using its real scene specs and Sharp. */
import path from 'node:path';
import { writeFile } from 'node:fs/promises';

import sharp from 'sharp';
import { createViteServer } from 'vitest/node';

const ROOT = path.resolve(import.meta.dirname, '../..');
const WEB_SOURCE = path.join(ROOT, 'packages/web/src');
const OUT = path.join(ROOT, 'assets/reward-thumbs');
const TILE = 64;
const PADDING = TILE / 4;
const HOST = TILE + 2 * PADDING;
const OUTPUT_SIZE = HOST * 3;
const BORDER = 2;
const PAW = path.join(ROOT, 'assets/avatars/seat/wolf-paw.png');
const REFERENCES = [
  'seatFlair:packHowl',
  'seatFlair:mapleFall',
  'seatAnimation:fullMoonArrival',
  'seatAnimation:curtainArrival',
];

function pngUri(bytes) {
  return 'data:image/png;base64,' + bytes.toString('base64');
}

function image(src, x, y, width, height, opacity = 1) {
  return `<image href="${src}" x="${x}" y="${y}" width="${width}" height="${height}" opacity="${opacity}" preserveAspectRatio="none"/>`;
}

function cssColor(color) {
  return typeof color === 'number' ? '#' + color.toString(16).padStart(6, '0') : color;
}

async function makePaw(tint) {
  const { width, height } = await sharp(PAW).metadata();
  const rgba = await sharp({ create: { width, height, channels: 4, background: tint } })
    .composite([{ input: PAW, blend: 'dest-in' }])
    .png()
    .toBuffer();
  const size = (TILE - 2 * BORDER) * 0.7;
  return image(pngUri(rgba), (TILE - size) / 2, (TILE - size) / 2, size, size);
}

async function bitmapUri(setId, assetUrl) {
  const filename = path.basename(assetUrl.split('?')[0]);
  return pngUri(
    await sharp(path.join(WEB_SOURCE, 'assets/mythic', setId, filename))
      .png()
      .toBuffer(),
  );
}

async function flairArt(ink, setId, id) {
  const [group] = ink.inkFlair(id).nodes;
  const [sprite] = group.children;
  if (group.kind !== 'group' || sprite.kind !== 'image' || group.children.length !== 1) {
    throw new Error(id + ': expected a static ink ornament');
  }
  const { left, top } = group.place(TILE);
  const { src, width, height } = sprite.art(TILE);
  // Tile-anchored decorations start at the padding edge, inside the plate border.
  return image(await bitmapUri(setId, src), left + BORDER, top + BORDER, width, height);
}

/** Translate only the shapes the ink entrance draws. Geometry and timing stay in the scene spec. */
async function entranceArt(ink, setId, id, frameOffset) {
  const spec = ink.inkArrival(id);
  if (
    typeof spec.above !== 'function' ||
    spec.beneath ||
    spec.clip !== 'rounded' ||
    (spec.thumbEffectScale ?? 1) !== 1
  ) {
    throw new Error(id + ': unsupported ink entrance layers');
  }
  const bits = new Map(
    await Promise.all(spec.images.map(async (url) => [url, await bitmapUri(setId, url)])),
  );
  const elements = [];
  let alpha = 1;
  let shape = '';
  const context = {
    rect(x, y, width, height) {
      shape = `rect x="${x}" y="${y}" width="${width}" height="${height}"`;
      return this;
    },
    circle(x, y, radius) {
      shape = `circle cx="${x}" cy="${y}" r="${radius}"`;
      return this;
    },
    fill(style) {
      elements.push(`<${shape} fill="${cssColor(style.color)}" fill-opacity="${style.alpha}"/>`);
      return this;
    },
    stroke(style) {
      elements.push(
        `<${shape} fill="none" stroke="${cssColor(style.color)}" stroke-opacity="${style.alpha}" stroke-width="${style.width}"/>`,
      );
      return this;
    },
    setFillStyle(style) {
      alpha = style.alpha;
    },
    texture(src, tint, x, y, width, height) {
      if (!bits.has(src) || tint !== 0xffffff) throw new Error(id + ': unsupported ink texture');
      elements.push(image(bits.get(src), x, y, width, height, alpha));
    },
  };
  spec.above(
    context,
    Math.round(spec.thumbFraction * spec.completeMs) + frameOffset,
    TILE,
    (url) => url,
  );
  return '<g clip-path="url(#tile)">' + elements.join('') + '</g>';
}

async function bake(ink, paw, kind, id, frameOffset = 0) {
  const set = kind === 'seatFlair' ? ink.inkSetOfFlair(id) : ink.inkSetOfEntrance(id);
  const art =
    kind === 'seatFlair'
      ? await flairArt(ink, set.id, id)
      : await entranceArt(ink, set.id, id, frameOffset);
  const { colors, AVATAR_CORNER_RATIO: ratio } = ink;
  // This is the concentric radius of the white ResidentAvatarTile, including its border.
  const radius = ratio * TILE + (1 - 2 * ratio) * BORDER;
  const plate = `<rect width="${TILE}" height="${TILE}" rx="${radius}"`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${HOST} ${HOST}" width="${OUTPUT_SIZE}" height="${OUTPUT_SIZE}">
    <defs><clipPath id="tile">${plate}/></clipPath></defs>
    <g transform="translate(${PADDING},${PADDING})">
      ${plate} fill="${colors.borderLight}"/>
      <rect x="${BORDER}" y="${BORDER}" width="${TILE - 2 * BORDER}" height="${TILE - 2 * BORDER}" rx="${radius - BORDER}" fill="${colors.surface}"/>
      ${paw}${art}
    </g>
  </svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 85, alphaQuality: 100, effort: 6 }).toBuffer();
}

async function compare(generated, reference) {
  const [actual, expected] = await Promise.all(
    [generated, reference].map((input) =>
      sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
    ),
  );
  const bounds = [actual, expected].map(({ data, info: { width, height } }) => {
    if (width !== OUTPUT_SIZE || height !== OUTPUT_SIZE || data[3] !== 0) {
      throw new Error('expected a transparent 288×288 card still');
    }
    const box = [width, height, 0, 0];
    for (let pixel = 0; pixel < width * height; pixel += 1) {
      if (data[pixel * 4 + 3] <= 10) continue;
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    }
    return box;
  });
  const edge = Math.max(...bounds[0].map((value, i) => Math.abs(value - bounds[1][i])));
  let error = 0;
  let count = 0;
  for (let i = 0; i < actual.data.length; i += 4) {
    const a = actual.data[i + 3];
    const b = expected.data[i + 3];
    if (a <= 10 && b <= 10) continue;
    error += Math.abs(a - b);
    for (let channel = 0; channel < 3; channel += 1) {
      error += Math.abs(actual.data[i + channel] * a - expected.data[i + channel] * b) / 255;
    }
    count += 4;
  }
  return { edge, mean: error / count };
}

async function main() {
  const [mode, ...targets] = process.argv.slice(2);
  if (!(
    (mode === '--reference' && targets.length === 0) ||
    ((mode === '--bake' || mode === '--verify') && targets.length > 0)
  )) {
    throw new Error(
      'Usage: node scripts/reward-thumbs/bake-ink.mjs --reference | --bake|--verify <kind:id> …',
    );
  }
  const server = await createViteServer({
    root: ROOT,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    resolve: {
      alias: [
        { find: /^@\//, replacement: WEB_SOURCE + '/' },
        {
          find: /^@game-judge\/game-engine\//,
          replacement: path.join(ROOT, 'packages/game-engine/src') + '/',
        },
      ],
    },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const modules = await Promise.all(
      [
        'scene/inkCollection',
        'scene/flairs/ink',
        'scene/entrances/ink',
        'config/avatarShape',
        'components/avatar/avatarSources',
        'theme/colors',
      ].map((modulePath) => server.ssrLoadModule(path.join(WEB_SOURCE, modulePath + '.ts'))),
    );
    const ink = Object.assign({}, ...modules);
    const paw = await makePaw(ink.resolveAvatarSource('preview', null).tint);
    for (const target of mode === '--reference' ? REFERENCES : targets) {
      if (!/^(seatFlair|seatAnimation):[a-z][a-zA-Z0-9]*$/.test(target)) {
        throw new Error('Invalid ink target: ' + target);
      }
      const [kind, id] = target.split(':');
      const file = path.join(OUT, kind, id + '.webp');
      const pixels = await bake(ink, paw, kind, id);
      if (mode === '--bake') {
        await writeFile(file, pixels);
        process.stdout.write(target + ': baked\n');
        continue;
      }
      let { edge, mean } = await compare(pixels, file);
      // A legacy screenshot could land on the preceding or following 16 ms draw tick.
      if (mode === '--reference' && kind === 'seatAnimation') {
        for (const offset of [-16, 16]) {
          const candidate = await bake(ink, paw, kind, id, offset);
          const shifted = await compare(candidate, file);
          if (shifted.mean < mean) ({ edge, mean } = shifted);
        }
      }
      process.stdout.write(`${target}: edge Δ ${edge}px, mean Δ ${mean.toFixed(2)}/255\n`);
      const matches = mode === '--reference' ? edge <= 4 && mean <= 5 : edge === 0 && mean <= 0.25;
      if (!matches) process.exitCode = 1;
    }
  } finally {
    await server.close();
  }
}

await main();
