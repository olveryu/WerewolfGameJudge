#!/usr/bin/env python3
"""Compose the 猜猜我是谁 box render from the game's own card art.

The cover, side and lid top are drawn flat and set in perspective over the 你画我猜 render, whose
studio floor and contact shadow stay, so both boxes share one camera and light. The card pictures
are the game's (`packages/web/src/games/forehead/assets/cards/`). Writes the lossless render that
`export.py` cuts and scales.

    python3 scripts/game-box/compose_forehead.py --font <a bold Songti or Noto Serif CJK file> \
        [--font-index <n>]
"""

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / 'assets/game-box/raw'
CARDS = ROOT / 'packages/web/src/games/forehead/assets/cards'
TITLE = '猜猜我是谁'
CREAM = (255, 243, 220)
INK = (66, 34, 20)
SIDE_BLUE = (28, 74, 110)

# Corners in the 1024x1280 render, clockwise from the top left as seen on each face.
FRONT_QUAD = [(171, 171), (938, 120), (913, 1063), (182, 1184)]
SIDE_QUAD = [(91, 138), (172, 171), (183, 1184), (105, 1119)]
TOP_QUAD = [(91, 138), (815, 93), (938, 121), (172, 172)]
FRONT_SIZE = (1200, 1500)
SIDE_SIZE = (150, 1500)
# The lid's seam, as a share of a face's height.
SEAM = 0.922
# Card, centre and width on the flat cover, tilt; later ones lie over earlier ones. No card reaches
# the right or bottom edge: `cutout.py` would read white there as the studio floor.
SCATTER = [
    ('A28', (130, 520), 300, 14),
    ('I14', (1015, 480), 255, -13),
    ('A17', (90, 860), 300, -9),
    ('J02', (1020, 800), 260, 10),
    ('I01', (170, 1210), 310, 12),
    ('A26', (1010, 1130), 270, -12),
    ('J04', (440, 1325), 265, -7),
    ('A35', (775, 1325), 265, 8),
]
DETECTIVE = ('J05', (600, 850), 640, -3)


def perspective(face: Image.Image, quad, size) -> Image.Image:
    """`face` set on `quad` of a transparent canvas of `size`."""
    width, height = face.size
    source = [(0, 0), (width, 0), (width, height), (0, height)]
    rows, values = [], []
    for (x, y), (u, v) in zip(quad, source):
        rows += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
        values += [u, v]
    coefficients = np.linalg.solve(np.array(rows, float), np.array(values, float))
    return face.transform(size, Image.PERSPECTIVE, coefficients, Image.BICUBIC)


def card(name: str, width: int) -> Image.Image:
    """One picture card with a white border and rounded corners."""
    border, radius = round(width * 0.045), round(width * 0.09)
    art = Image.open(CARDS / f'{name}.webp').convert('RGB')
    inner = width - 2 * border
    face = Image.new('RGB', (width, width), (255, 252, 245))
    face.paste(art.resize((inner, inner), Image.LANCZOS), (border, border))
    mask = Image.new('L', (width * 4, width * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, width * 4 - 1, width * 4 - 1), radius * 4, 255)
    out = face.convert('RGBA')
    out.putalpha(mask.resize((width, width), Image.LANCZOS))
    return out


def drop(cover: Image.Image, piece: Image.Image, centre, blur: int) -> None:
    """Lay `piece` on the cover with a soft shadow below it."""
    x, y = centre[0] - piece.width // 2, centre[1] - piece.height // 2
    shadow = Image.new('RGBA', cover.size)
    shadow.paste((8, 24, 44, 150), (x + blur // 2, y + blur), piece.getchannel('A'))
    cover.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(blur)))
    layer = Image.new('RGBA', cover.size)
    layer.paste(piece, (x, y))
    cover.alpha_composite(layer)


def draw_title(cover: Image.Image, font_file: str, font_index: int) -> None:
    font = ImageFont.truetype(font_file, 200, index=font_index)
    centre = (cover.width // 2, 215)
    glow = Image.new('RGBA', cover.size)
    ImageDraw.Draw(glow).text(
        (centre[0] + 4, centre[1] + 10), TITLE, INK + (235,), font, 'mm', stroke_width=12
    )
    cover.alpha_composite(glow.filter(ImageFilter.GaussianBlur(9)))
    ImageDraw.Draw(cover).text(
        centre, TITLE, CREAM, font, 'mm', stroke_width=5, stroke_fill=INK
    )


def shade_seam(face: Image.Image) -> None:
    y = round(face.height * SEAM)
    lines = Image.new('RGBA', face.size)
    pen = ImageDraw.Draw(lines)
    pen.line((0, y, face.width, y), (10, 20, 34, 170), 3)
    pen.line((0, y + 3, face.width, y + 3), (255, 255, 255, 90), 2)
    face.alpha_composite(lines)


def draw_front(font_file: str, font_index: int) -> Image.Image:
    width, height = FRONT_SIZE
    ys, xs = np.mgrid[0:height, 0:width].astype(float)
    # A warm light behind the detective, falling off to the side's blue.
    reach = np.hypot((xs - width / 2) / width, (ys - 830) / height)
    weight = np.clip(1 - reach / 0.72, 0, 1)[..., None] ** 1.1
    rays = 0.5 + 0.5 * np.cos(np.arctan2(ys - 830, xs - width / 2) * 18)[..., None]
    weight = np.clip(weight * (0.88 + 0.16 * rays), 0, 1)
    colour = np.array((38, 100, 146)) * (1 - weight) + np.array((255, 214, 130)) * weight
    cover = Image.fromarray(colour.astype(np.uint8)).convert('RGBA')
    for name, centre, size, tilt in SCATTER:
        drop(cover, card(name, size).rotate(tilt, Image.BICUBIC, expand=True), centre, 14)
    name, centre, size, tilt = DETECTIVE
    drop(cover, card(name, size).rotate(tilt, Image.BICUBIC, expand=True), centre, 26)
    draw_title(cover, font_file, font_index)
    shade_seam(cover)
    # Laminate: light from the upper left, one diagonal sheen.
    slope = (xs / width + ys / height) / 2
    light = 0.10 * (0.5 - slope) + 0.10 * np.exp(-(((slope - 0.36) / 0.055) ** 2))
    rgb = np.asarray(cover.convert('RGB')).astype(float)
    light = light[..., None]
    lit = np.where(light > 0, rgb + (255 - rgb) * light, rgb * (1 + light))
    return Image.fromarray(np.clip(lit, 0, 255).astype(np.uint8)).convert('RGBA')


def draw_side(font_file: str, font_index: int) -> Image.Image:
    width, height = SIDE_SIZE
    fall = np.linspace(1.08, 0.86, height)[:, None, None]
    face = np.clip(np.array(SIDE_BLUE) * np.repeat(fall, width, axis=1), 0, 255)
    side = Image.fromarray(face.astype(np.uint8)).convert('RGBA')
    font = ImageFont.truetype(font_file, 92, index=font_index)
    pen = ImageDraw.Draw(side)
    for i, glyph in enumerate(TITLE):
        pen.text((width // 2 + 2, 430 + i * 128), glyph, CREAM, font, 'mm')
    shade_seam(side)
    return side


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--font', required=True)
    parser.add_argument('--font-index', type=int, default=0)
    args = parser.parse_args()
    box = Image.open(RAW / 'drawguess.webp').convert('RGBA')
    scale = 2
    canvas = box.resize((box.width * scale, box.height * scale), Image.LANCZOS)
    front = draw_front(args.font, args.font_index)
    # The lid's top continues the cover's upper edge, turned to the light.
    top = Image.blend(
        front.crop((0, 0, front.width, 60)).resize((front.width, 120)),
        Image.new('RGBA', (front.width, 120), (255, 255, 255, 255)),
        0.16,
    )
    faces = [(top, TOP_QUAD), (draw_side(args.font, args.font_index), SIDE_QUAD), (front, FRONT_QUAD)]
    for face, quad in faces:
        canvas.alpha_composite(
            perspective(face, [(x * scale, y * scale) for x, y in quad], canvas.size)
        )
    # The cardboard's edges catch the light.
    edges = Image.new('RGBA', canvas.size)
    pen = ImageDraw.Draw(edges)
    corner, bottom, far, back = FRONT_QUAD[0], FRONT_QUAD[3], FRONT_QUAD[1], SIDE_QUAD[0]
    for start, end, alpha in ((corner, bottom, 90), (corner, far, 120), (back, corner, 70)):
        pen.line([(x * scale, y * scale) for x, y in (start, end)], (255, 255, 255, alpha), 3)
    canvas.alpha_composite(edges.filter(ImageFilter.GaussianBlur(1.2)))
    out = canvas.resize(box.size, Image.LANCZOS).convert('RGB')
    out.save(RAW / 'forehead.webp', lossless=True, quality=100, method=6)


if __name__ == '__main__':
    main()
