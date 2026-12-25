#!/usr/bin/env python3
"""Compose the 猜猜我是谁 key art from the game's own card art.

Ten of the game's picture cards lie around a larger one, the detective of the box. The cards, their
frames and their shadows come from the box's script (`compose_forehead.py`), and the palette follows
the box: blue, cream and gold. The app crops the picture to a square (statistics and recent rooms,
as small as 40 pixels) and to a 3:1 band (the guide's cover): the detective fills the square and
its face stays inside the band. No question mark: at 40 pixels it reads as a missing picture.

Writes `packages/web/src/assets/game-art/forehead.webp`, 960x640 like every game's key art.

    python3 scripts/game-box/compose_forehead_art.py
"""

import math

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from compose_forehead import ROOT, card, drop

OUT = ROOT / 'packages/web/src/assets/game-art/forehead.webp'
SIZE = (960, 640)
QUALITY = 88
# Drawn at twice the exported size; every measure below is in these pixels.
CANVAS = (1920, 1280)
CENTRE = (960, 640)
TABLE_LIT, TABLE, TABLE_FAR = (96, 168, 208), (56, 128, 178), (28, 76, 122)
GLOW = (255, 214, 120)
SPARK = (255, 246, 214)

# Card, centre, width, tilt; later ones lie over earlier ones. The first two flank the detective in
# the guide's band; the far cards sink into the table's blue.
RING = [
    ('J07', (184, 680), 380, 10),
    ('I01', (1744, 688), 380, -11),
    ('J04', (622, 104), 352, 8),
    ('A26', (1312, 96), 360, -10),
    ('I14', (610, 1204), 360, 7),
    ('A29', (1316, 1208), 360, -9),
    ('A17', (232, 252), 452, -14),
    ('J02', (1700, 240), 444, 13),
    ('A28', (272, 1132), 452, -10),
    ('A35', (1644, 1124), 452, 11),
]
HERO, HERO_WIDTH, HERO_TILT = 'J05', 820, -3
# Sparkles beside the detective: centre, radius.
SPARKLES = [((1462, 424), 34), ((470, 900), 28), ((470, 408), 20)]


def grain(size, thick: int, long: int) -> np.ndarray:
    """Diagonal crayon streaks `thick` by `long`, each a shade in 0..1."""
    width, height = size
    ys, xs = np.mgrid[0:height, 0:width].astype(np.int64)
    # An integer hash of each streak's place, not a random generator: every run draws the same.
    mixed = ((xs + ys) // thick * 73856093 ^ (xs - ys + height) // long * 19349663) & 0xFFFFFFFF
    mixed = (mixed ^ mixed >> 13) * 1274126177 & 0xFFFFFFFF
    return ((mixed ^ mixed >> 16) & 0xFFFF) / 0xFFFF


def painted(colour: np.ndarray) -> Image.Image:
    """A layer from an array of colours."""
    return Image.fromarray(np.clip(colour, 0, 255).astype(np.uint8)).convert('RGBA')


def tinted(mask: Image.Image, colour, strength: float = 1.0) -> Image.Image:
    """`colour` wherever `mask` is lit, at `strength` of the mask's own opacity."""
    piece = Image.new('RGBA', mask.size, colour + (0,))
    piece.putalpha(mask.point(lambda value: round(value * strength)))
    return piece


def star(pen: ImageDraw.ImageDraw, centre, radius: float, fill) -> None:
    """A four-pointed sparkle."""
    reach = (radius, radius * 0.3)
    turns = [i * math.pi / 4 for i in range(8)]
    pen.polygon(
        [
            (centre[0] + reach[i % 2] * math.sin(turn), centre[1] - reach[i % 2] * math.cos(turn))
            for i, turn in enumerate(turns)
        ],
        fill,
    )


def table(reach: np.ndarray, bearing: np.ndarray) -> Image.Image:
    """The table: lit under the detective, darker towards the corners, rays fanning out of it."""
    lit = (np.clip(1 - reach / 0.5, 0, 1) ** 1.4)[..., None]
    far = (np.clip((reach - 0.25) / 0.5, 0, 1) ** 1.5)[..., None]
    colour = np.array(TABLE) * (1 - lit) + np.array(TABLE_LIT) * lit
    colour = colour * (1 - far) + np.array(TABLE_FAR) * far
    rays = np.clip(np.cos(bearing * 16) * 3, -1, 1) * np.clip(reach / 0.15, 0, 1)
    streaks = grain(CANVAS, 3, 26)
    return painted(colour * ((1 + 0.07 * rays) * (0.965 + 0.07 * streaks))[..., None])


def glow(scene: Image.Image, piece: Image.Image) -> None:
    """A golden light behind `piece` at the centre, reaching a little past its edge."""
    plate = piece.getchannel('A').resize((round(piece.width * 1.05), round(piece.height * 1.05)))
    light = Image.new('RGBA', scene.size)
    light.paste(GLOW, (CENTRE[0] - plate.width // 2, CENTRE[1] - plate.height // 2), plate)
    scene.alpha_composite(light.filter(ImageFilter.GaussianBlur(34)))


def main() -> None:
    ys, xs = np.mgrid[0 : CANVAS[1], 0 : CANVAS[0]].astype(float)
    # Each pixel's distance from the detective, as a share of the canvas, and its bearing.
    reach = np.hypot((xs - CENTRE[0]) / CANVAS[0], (ys - CENTRE[1]) / CANVAS[1])
    scene = table(reach, np.arctan2(ys - CENTRE[1], xs - CENTRE[0]))
    for name, centre, width, tilt in RING:
        drop(scene, card(name, width).rotate(tilt, Image.BICUBIC, expand=True), centre, 18)
    dusk = np.clip((reach - 0.3) / 0.42, 0, 1) ** 1.6 * 0.34
    scene.alpha_composite(tinted(Image.fromarray((dusk * 255).astype(np.uint8)), TABLE_FAR))
    pen = ImageDraw.Draw(scene)
    for centre, radius in SPARKLES:
        star(pen, centre, radius, SPARK)
    hero = card(HERO, HERO_WIDTH).rotate(HERO_TILT, Image.BICUBIC, expand=True)
    glow(scene, hero)
    drop(scene, hero, CENTRE, 24)
    scene.resize(SIZE, Image.LANCZOS).convert('RGB').save(OUT, quality=QUALITY, method=6)
    print(f'{OUT.relative_to(ROOT)} {OUT.stat().st_size} bytes')


if __name__ == '__main__':
    main()
