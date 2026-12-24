"""Compose a paper-wrapped box from a flat, lettering-free cover illustration."""

from functools import cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

THEME = Path(__file__).resolve().parents[2] / 'packages/web/src/theme'
INK = '#28261e'
PAPER = '#fcf2d8'

# Title and spine ink are print specifications, not part of the supplied illustration.
PRINTS = {
    'main': ('主游戏', '#3c4a42'),
    'mini': ('小游戏', '#747d64'),
    'werewolf': ('狼人杀', '#263e49'),
    'avalon': ('阿瓦隆', '#255549'),
    'secrethitler': ('秘密希特勒', '#603b32'),
    'drawguess': ('你画我猜', '#466b65'),
    'fibking': ('瞎掰王', '#794b37'),
    'pictionary': ('画画接龙', '#3d5966'),
    'undercover': ('谁是卧底', '#444554'),
    'storyrelay': ('轮流讲故事', '#804937'),
    'spotmatch': ('一眼成对', '#415b48'),
    'decrypto': ('解码战', '#374750'),
    'toolbox': ('聚会工具', '#7a5235'),
    'drawbluff': ('画里有话', '#3d5f58'),
    'forehead': ('猜猜我是谁', '#624252'),
}


@cache
def typefaces(size):
    return [ImageFont.truetype(THEME / f'MaShanZheng{part}.woff2', size)
            for part in ('Home', '')]


def letter(draw, xy, char, size, ink):
    """Centre the painted glyph, not its advance, using the client's two disjoint subsets."""
    for font in typefaces(size):
        if bytes(font.getmask(char)) != bytes(font.getmask('\u0378')):
            left, top, right, bottom = draw.textbbox((0, 0), char, font=font)
            x, y = xy
            draw.text((x - (right + left) / 2, y - (bottom + top) / 2), char, ink, font)
            return
    raise ValueError(f'No brush glyph for {char!r} in {THEME}')


def frame(draw, bounds, weight):
    x, y, right, bottom = bounds
    draw.line([(x, y + 4), (right - 2, y), (right, bottom - 5), (x + 4, bottom),
               (x, y)], INK, weight, joint='curve')
    draw.line([(x + 10, y - 2), (right - 6, y + 6), (right - 5, bottom)], INK, 2)
    draw.line([(x - 3, y + 24), (x + 7, bottom + 3), (right - 16, bottom - 1)], INK, 2)


def cover(art, title):
    width, height = art.size
    board = Image.new('RGB', art.size, '#eddfbd')
    margin = round(min(art.size) * .04)
    picture = ImageOps.fit(art.convert('RGB'), (width - 2 * margin, height - 2 * margin))
    fade = Image.linear_gradient('L').resize(picture.size).point(lambda v: min(255, v * 10))
    board.paste(picture, (margin, margin), fade)
    draw = ImageDraw.Draw(board)
    frame(draw, (24, 28, width - 23, height - 29), 9)
    step = min(166, (height - 220) // (len(title) + 1))
    centre = width - margin - round(step * .94)
    top = margin + 24
    half = round(step * .73)
    padding = round(step * .22)
    bottom = top + len(title) * step + 2 * padding
    label = (centre - half, top, centre + half, bottom)
    draw.rectangle(label, PAPER)
    frame(draw, label, 5)
    for index, char in enumerate(title):
        letter(draw, (centre, top + padding + round((index + .5) * step)), char, step, INK)
    return board


def paper_box(art):
    """Render lid and spine in the same projection, with the bottom corner on the shelf."""
    title, side = PRINTS[Path(art.filename).stem]
    width, height = art.size
    depth = round(min(art.size) * .143)
    rise = round(depth * .51)
    slope = .061 if width < height else .036
    lift = round(width * slope)
    board = Image.new('RGB', (width + depth, height + rise), side)
    draw = ImageDraw.Draw(board)
    for x, colour, weight in [(5, '#252520', 9), (depth - 18, '#262823', 12),
                              (depth - 8, '#b3af90', 4)]:
        draw.line((x, 0, x, height + rise), colour, weight)
    # The lid occludes the spine rules above the diagonal fold.
    draw.polygon([(0, 0), (width, 0), (width + depth, rise), (depth, rise)], '#d7cba9', INK, 4)
    board.paste(cover(art, title), (depth, rise))
    # Vary the paper grain, never the outline or lettering, between pixels.
    noise = np.random.default_rng(0).normal(0, 6, (board.height, board.width, 1))
    paper = Image.fromarray(np.clip(np.asarray(board) + noise, 0, 255).astype('uint8'))
    mask = Image.new('L', board.size)
    ImageDraw.Draw(mask).polygon([(0, 0), (width, 0), (board.width, rise),
                                 (board.width, board.height), (depth, board.height),
                                 (0, height)], 255)
    paper.putalpha(mask)
    # Leave room for the shadow without adding whitespace below the foot.
    margin = 52
    size = (board.width + 2 * margin, board.height + lift)
    box = paper.transform(size, Image.Transform.AFFINE,
                          (1, 0, -margin, slope, 1, -lift - slope * (depth + margin)),
                          Image.Resampling.BICUBIC)
    shadow = Image.new('L', size)
    shadow.paste(box.getchannel('A'), (-15, 29))
    result = Image.new('RGBA', size)
    result.putalpha(shadow.filter(ImageFilter.GaussianBlur(22)).point(lambda v: round(v * .26)))
    return Image.alpha_composite(result, box)
