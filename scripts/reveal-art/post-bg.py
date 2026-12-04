"""Background grids -> the reveal's card scenes (packages/web/src/assets/reveal/bg/<id>.webp).

Two steps, so every committed file can be reproduced from what is archived:

1. cut: each grid image (assets/reveal/raw/bg/grid-*.webp) holds 2 or 4 scenes separated by solid
   black lines. This finds the divider(s) near the middle, cuts the cells, centre-crops each to 2:3
   and resizes it to 400x600 — the colour scene, archived in assets/reveal/raw/bg/scenes/.
2. ink: the colour scene -> the ink-grey card scene the reveal shows (user 2026-12-04 18:19: the
   v6 prototype's ink-grey set, so no faction colour shows across the table). Luminance -> 1%/99%
   percentile stretch -> linear map from ink to paper x 0.63 -> 416x624, lossy WebP q80. Ink and
   paper are read from `revealColors` in packages/web/src/theme/colors.ts, so the colours keep one
   source; the script fails when it cannot find them.

The 8 scenes in grid-a/grid-b were cut before this script existed (crop boxes unrecorded), so `cut`
does not reproduce their archived colour scenes exactly; `ink` reproduces every committed file from
its archived colour scene (mean absolute difference about 2.5/255, see `verify`).

Usage:
  python3 post-bg.py cut <grid> <layout> <scene_dir> <id> [<id> ...]
      layout: 2x2 (ids top-left, top-right, bottom-left, bottom-right) or 1x2 (ids left, right)
  python3 post-bg.py ink <scene_dir> <out_dir> <id> [<id> ...]
  python3 post-bg.py verify <scene_dir> <out_dir> <id> [<id> ...]
      re-inks and prints the mean absolute difference (0-255) against the files in out_dir
"""
import os
import re
import sys

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
COLORS_TS = os.path.join(ROOT, 'packages', 'web', 'src', 'theme', 'colors.ts')
SCENE_SIZE = (400, 600)
CARD_SIZE = (416, 624)
QUALITY = 80
PAPER_SCALE = 0.63
DARK = 12  # a divider row/column averages below this
SEARCH = 120  # look for the divider within this many px of the centre


def reveal_color(name: str) -> np.ndarray:
    source = open(COLORS_TS, encoding='utf-8').read()
    block = re.search(r'export const revealColors = \{(.*?)\n\}', source, re.S)
    if block is None:
        raise SystemExit(f'revealColors not found in {COLORS_TS}')
    match = re.search(rf"\b{name}: '#([0-9A-Fa-f]{{6}})'", block.group(1))
    if match is None:
        raise SystemExit(f'revealColors.{name} not found in {COLORS_TS}')
    hex_value = match.group(1)
    return np.array([int(hex_value[i : i + 2], 16) for i in (0, 2, 4)], float)


def divider(profile: np.ndarray) -> tuple[int, int]:
    mid = len(profile) // 2
    dark = [i for i in range(mid - SEARCH, mid + SEARCH) if profile[i] < DARK]
    if not dark:
        raise SystemExit('no divider found near the centre')
    return min(dark), max(dark)


def crop_2_3(cell: Image.Image) -> Image.Image:
    w, h = cell.size
    if w / h > 2 / 3:
        nw = round(h * 2 / 3)
        return cell.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    nh = round(w * 1.5)
    return cell.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))


def cells(grid: Image.Image, layout: str) -> list[Image.Image]:
    gray = np.asarray(grid.convert('L')).astype(float)
    w, h = grid.size
    x0, x1 = divider(gray.mean(0))
    columns = [(0, x0), (x1 + 1, w)]
    if layout == '1x2':
        rows = [(0, h)]
    elif layout == '2x2':
        y0, y1 = divider(gray.mean(1))
        rows = [(0, y0), (y1 + 1, h)]
    else:
        raise SystemExit(f'unknown layout {layout}')
    return [grid.crop((left, top, right, bottom)) for top, bottom in rows for left, right in columns]


def ink(scene: Image.Image, ink_rgb: np.ndarray, light_rgb: np.ndarray) -> Image.Image:
    luminance = np.asarray(scene.convert('L').resize(CARD_SIZE, Image.LANCZOS)).astype(float)
    lo, hi = np.percentile(luminance, [1, 99])
    t = np.clip((luminance - lo) / (hi - lo), 0, 1)[..., None]
    return Image.fromarray((ink_rgb * (1 - t) + light_rgb * t).round().astype(np.uint8))


def main(argv: list[str]) -> None:
    command, *rest = argv
    if command == 'cut':
        src, layout, scene_dir, *ids = rest
        grid = Image.open(src).convert('RGB')
        scenes = [crop_2_3(cell).resize(SCENE_SIZE, Image.LANCZOS) for cell in cells(grid, layout)]
        if len(ids) != len(scenes):
            raise SystemExit(f'{layout} has {len(scenes)} cells, got {len(ids)} ids')
        for scene_id, scene in zip(ids, scenes):
            scene.save(os.path.join(scene_dir, f'{scene_id}.webp'), quality=QUALITY)
            print(scene_id, 'cut')
        return
    if command not in ('ink', 'verify'):
        raise SystemExit(f'unknown command {command}')
    scene_dir, out_dir, *ids = rest
    ink_rgb = reveal_color('ink')
    light_rgb = reveal_color('paper') * PAPER_SCALE
    for scene_id in ids:
        card = ink(Image.open(os.path.join(scene_dir, f'{scene_id}.webp')).convert('RGB'), ink_rgb, light_rgb)
        path = os.path.join(out_dir, f'{scene_id}.webp')
        if command == 'verify':
            reference = np.asarray(Image.open(path).convert('RGB')).astype(float)
            print(scene_id, round(float(abs(np.asarray(card).astype(float) - reference).mean()), 2))
        else:
            card.save(path, quality=QUALITY)
            print(scene_id, 'inked')


if __name__ == '__main__':
    main(sys.argv[1:])
