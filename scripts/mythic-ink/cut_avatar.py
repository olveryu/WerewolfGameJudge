#!/usr/bin/env python3
"""Ink collection avatars: generated 1600² white-background art → `assets/avatars/raw/<id>.png`.

usage: ~/workspace/.venv-rembg/bin/python scripts/mythic-ink/cut_avatar.py <id>=<source image> …

Step 3 of `docs/portrait-prompts.md`: rembg `u2netp` removes the white background, then near-white
pixels in a 6 px band along the cut edge are keyed out too (not inside the figure, so white
highlights stay). Avatars in FLOOD_CUT, where u2netp drops most of the figure, are keyed instead
by flooding the white background from the border (`keying.flood`). Output is 512×512 RGBA; run `scripts/process_avatars.py <id> …` afterwards for
the badges and WebPs.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from rembg import new_session, remove
from scipy import ndimage

from keying import flood, key_enclosed_white

REPO = Path(__file__).resolve().parents[2]
RAW = REPO / 'assets' / 'avatars' / 'raw'
SIZE = 512
EDGE_BAND = 6
NEAR_WHITE = 235
# u2netp keeps only the antlers of the antler king (2026-12-05); its background is plain white.
FLOOD_CUT = {'antlerKing'}
# Enclosed white gaps (between staff, hair and antlers) larger than this share are background.
ENCLOSED_WHITE = 0.0005


def cut(avatar_id: str, source: Path, session) -> Image.Image:
    if avatar_id in FLOOD_CUT:
        art = np.asarray(Image.open(source).convert('RGB'))
        alpha = (key_enclosed_white(art, flood(art), ENCLOSED_WHITE) * 255).round().astype(np.uint8)
        return Image.fromarray(np.dstack([art, alpha]), 'RGBA').resize((SIZE, SIZE), Image.LANCZOS)
    image = Image.open(source).convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)
    rgba = np.asarray(remove(image, session=session).convert('RGBA')).copy()
    alpha = rgba[..., 3] > 0
    band = alpha & ~ndimage.binary_erosion(alpha, iterations=EDGE_BAND)
    white = rgba[..., :3].min(axis=2) >= NEAR_WHITE
    rgba[band & white, 3] = 0
    return Image.fromarray(rgba, 'RGBA')


def main() -> None:
    pairs = [arg.split('=', 1) for arg in sys.argv[1:]]
    if not pairs or any(len(pair) != 2 for pair in pairs):
        raise SystemExit(__doc__)
    session = new_session('u2netp')
    for avatar_id, source in pairs:
        out = RAW / f'{avatar_id}.png'
        cut(avatar_id, Path(source), session).save(out)
        print(out.relative_to(REPO))


if __name__ == '__main__':
    main()
