#!/usr/bin/env python3
"""Mythic avatars: generated 1600² white-background art → `assets/avatars/raw/<id>.png`.

usage: python3 scripts/mythic-ink/cut_avatar.py <id>=<source image> …

Step 3 of the mythic-avatar section of `docs/portrait-prompts.md`, in two parts:

1. Framing. Every mythic avatar sits in the same seat geometry, so the figure is placed by one rule
   instead of by hand: scale the 1600² source uniformly so the empty band above the figure is
   AVATAR_TOP_MARGIN (`sets.py`) of the side, keep the bottom edge aligned (the waist stays cut by
   the bottom), and move the head and shoulders (alpha centroid of the top HEAD_BAND of the cut) to the horizontal centre.
   A scale above 1 crops the sides and bottom of the source; below 1 pads with white. The framing is
   baked into the 1600² source before the cut, so the 512² output is never upscaled. There are no
   per-avatar offsets: frame ornaments must clear this framing (`fit_frame.py` checks it).
2. Cut. The white background is keyed by flooding it from the border (`keying.flood`); enclosed
   white regions larger than ENCLOSED_WHITE of the image are keyed as background too. The prompts
   ask for tinted, not pure white, cloth and props, so these defaults hold for every avatar.

Each avatar prints one JSON line with its framing (scale, offset, centring passes) and its final
metrics. Run `scripts/process_avatars.py <id> …` afterwards for the badges and WebPs.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from keying import flood, key_enclosed_white
from sets import AVATAR_TOP_MARGIN

REPO = Path(__file__).resolve().parents[2]
RAW = REPO / 'assets' / 'avatars' / 'raw'
SOURCE_SIZE = 1600
SIZE = 512
# Enclosed white gaps (between staff, hair and antlers) larger than this share are background.
ENCLOSED_WHITE = 0.0005
# The head and shoulders: the top share of the cut whose alpha centroid is centred.
HEAD_BAND = 0.35
# Rescaling moves the head band, so the centre is measured again; it must be reached in this many passes.
CENTRE_TOLERANCE = 0.004
CENTRE_PASSES = 3


def key(art: np.ndarray) -> np.ndarray:
    """Cut a 1600² RGB array off its white background; returns the 512² RGBA array."""
    alpha = (key_enclosed_white(art, flood(art), ENCLOSED_WHITE) * 255).round().astype(np.uint8)
    return np.asarray(Image.fromarray(np.dstack([art, alpha]), 'RGBA').resize((SIZE, SIZE), Image.LANCZOS))


def measure(rgba: np.ndarray) -> dict:
    """Placement metrics of a cut as shares of the side, at the precision the framing uses."""
    a = rgba[..., 3] > 127
    side = a.shape[0]
    ys, xs = np.nonzero(a)
    if not len(ys):
        raise ValueError('the cut is empty')
    lum = rgba[..., :3][a].astype(float) @ [0.299, 0.587, 0.114]
    return dict(top_empty=round(ys.min() / side, 3),
                head_cx=round(float(np.nonzero(a[: int(side * HEAD_BAND)])[1].mean()) / side, 3),
                coverage=round(float(a.mean()), 3),
                brightness=round(float(lum.mean()), 1),
                side_margins=[round(xs.min() / side, 3), round(1 - xs.max() / side, 3)])


def frame_and_cut(avatar_id: str, source: Path) -> tuple[Image.Image, dict]:
    art = Image.open(source).convert('RGB')
    if art.size != (SOURCE_SIZE, SOURCE_SIZE):
        raise ValueError(f'{avatar_id}: {source} is {art.size[0]}×{art.size[1]}, expected {SOURCE_SIZE}²')
    before = measure(key(np.asarray(art)))
    scale = (1 - AVATAR_TOP_MARGIN) / (1 - before['top_empty'])
    side = round(SOURCE_SIZE * scale)
    scaled = art.resize((side, side), Image.LANCZOS)
    x = round(SOURCE_SIZE / 2 - before['head_cx'] * side)
    y = SOURCE_SIZE - side
    passes = []
    for _ in range(CENTRE_PASSES):
        canvas = Image.new('RGB', (SOURCE_SIZE, SOURCE_SIZE), (255, 255, 255))
        canvas.paste(scaled, (x, y))
        out = key(np.asarray(canvas))
        after = measure(out)
        passes.append(dict(x=x, head_cx=after['head_cx']))
        if abs(after['head_cx'] - 0.5) <= CENTRE_TOLERANCE:
            record = dict(id=avatar_id, source=str(source), before=before, scale=round(scale, 4), x=x, y=y,
                          passes=passes, after=after)
            return Image.fromarray(out, 'RGBA'), record
        x += round((0.5 - after['head_cx']) * SOURCE_SIZE)
    raise ValueError(f'{avatar_id}: head band not centred within {CENTRE_TOLERANCE} after {CENTRE_PASSES} passes: {passes}')


def main() -> None:
    pairs = [arg.split('=', 1) for arg in sys.argv[1:]]
    if not pairs or any(len(pair) != 2 for pair in pairs):
        raise SystemExit(__doc__)
    for avatar_id, source in pairs:
        image, record = frame_and_cut(avatar_id, Path(source))
        out = RAW / f'{avatar_id}.png'
        image.save(out)
        print(json.dumps({**record, 'out': str(out.relative_to(REPO))}, ensure_ascii=False))


if __name__ == '__main__':
    main()
