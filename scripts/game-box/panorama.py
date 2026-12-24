"""Extend the wordless cover into a landscape without stretching or cropping its subject."""

import numpy as np
from PIL import Image, ImageDraw


def panorama(art: Image.Image) -> Image.Image:
    """Continue the cover's sky, mist and ink into a pair of distant, layered ridges."""
    width, height = 1920, 640
    rng = np.random.default_rng(17)
    sky, mist, ink = (art.crop(bounds).resize((1, 1), Image.BOX).getpixel((0, 0))
                      for bounds in [(0, 0, art.width, art.height // 10),
                                     (art.width * 4 // 5, art.height // 3, art.width, art.height // 2),
                                     (0, art.height * 19 // 20, art.width, art.height)])
    wash = Image.linear_gradient('L').resize((width, height)).point(lambda v: min(255, v * 1.65))
    paper = Image.composite(Image.new('RGB', wash.size, mist), Image.new('RGB', wash.size, sky), wash)
    draw = ImageDraw.Draw(paper, 'RGBA')
    x = np.arange(width)
    for horizon, alpha in [(310, 42), (390, 68), (495, 114), (610, 200)]:
        ridge = np.full(width, float(horizon))
        for step, amplitude in [(165, 122), (41, 31), (9, 9), (2, 3)]:
            knots = np.arange(0, width + step, step)
            ridge += np.interp(x, knots, rng.uniform(-amplitude, amplitude, len(knots)))
        draw.polygon([(0, height), *enumerate(ridge.astype(int).tolist()), (width, height)],
                     fill=(*ink, alpha))
        for _ in range(18):
            left = int(rng.integers(width))
            y = int(rng.integers(horizon, horizon + 65))
            draw.line((left, y, left + int(rng.integers(30, 260)), y - 3), (*mist, 75), 3)
    for left, top, span in [(245, 151, 30), (301, 132, 19), (1570, 197, 26), (1626, 163, 39)]:
        draw.polygon([(left - span, top), (left, top + span // 4), (left + span, top - 6),
                      (left, top + span // 2)], (*ink, 184))
    grain = rng.normal(0, 6, (height, width, 1))
    paper = Image.fromarray(np.clip(np.asarray(paper) + grain, 0, 255).astype('uint8'))

    picture = art.resize((round(art.width * height / art.height), height), Image.LANCZOS)
    # Feather only the outer wash. The subject is deliberately left of the title strip.
    edge = np.linspace(0, 1, picture.width)
    fade = np.minimum(edge / .09, (1 - edge) / .22).clip(0, 1)
    mask = Image.fromarray((fade * 255).astype('uint8')[None, :]).resize(picture.size)
    paper.paste(picture, ((width - picture.width) // 2 + picture.width // 10, 0), mask)
    return paper
