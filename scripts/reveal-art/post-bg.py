"""Background grid -> the reveal's card scenes (packages/web/src/assets/reveal/bg/<id>.webp).

Each grid image holds 2 or 4 scenes separated by solid black lines (the prompts in prompts.md ask
for 12 px). This finds the divider(s) near the middle, cuts the cells, centre-crops each to 2:3 and
resizes it to 400x600, saved as lossy WebP q80 — the colour card scene, unchanged otherwise (the
reveal darkens it in CSS).

Usage:
  python3 post-bg.py <grid> <layout> <out_dir> <id> [<id> ...]
      layout: 2x2 (ids top-left, top-right, bottom-left, bottom-right) or 1x2 (ids left, right)
  python3 post-bg.py verify <grid> <layout> <out_dir> <id> [<id> ...]
      re-cuts and prints the mean absolute difference (0-255) against the files in out_dir
"""
import os
import sys

import numpy as np
from PIL import Image

SIZE = (400, 600)
QUALITY = 80
DARK = 12  # a divider row/column averages below this
SEARCH = 120  # look for the divider within this many px of the centre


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


def scenes(src: str, layout: str) -> list[Image.Image]:
    grid = Image.open(src).convert('RGB')
    return [crop_2_3(cell).resize(SIZE, Image.LANCZOS) for cell in cells(grid, layout)]


def main(argv: list[str]) -> None:
    verify = argv[0] == 'verify'
    src, layout, out_dir, *ids = argv[1:] if verify else argv
    images = scenes(src, layout)
    if len(ids) != len(images):
        raise SystemExit(f'{layout} has {len(images)} cells, got {len(ids)} ids')
    for scene_id, image in zip(ids, images):
        path = os.path.join(out_dir, f'{scene_id}.webp')
        if verify:
            reference = np.asarray(Image.open(path).convert('RGB')).astype(float)
            print(scene_id, round(float(abs(np.asarray(image).astype(float) - reference).mean()), 2))
        else:
            image.save(path, quality=QUALITY)
            print(scene_id, 'written')


if __name__ == '__main__':
    main(sys.argv[1:])
